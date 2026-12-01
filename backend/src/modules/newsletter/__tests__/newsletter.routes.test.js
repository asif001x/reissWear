import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { NewsletterSubscriber } from '../newsletterSubscriber.model.js';
import { signedInCustomer } from '../../../../tests/helpers/commerce.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';
import { ORIGIN, createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';

useTestDatabase();
const app = createTestApp();

const SUBSCRIBE = '/api/v1/newsletter/subscribers';
const ADMIN_LIST = '/api/v1/admin/newsletter/subscribers';
const subscribe = (body, theApp = app) =>
  request(theApp).post(SUBSCRIBE).set('Origin', ORIGIN).send(body);

beforeEach(async () => {
  await seedSystemRoles();
});

describe('POST /newsletter/subscribers', () => {
  it('stores the address once (trimmed, lower-cased); a repeat gets the same answer', async () => {
    const first = await subscribe({ email: '  Rahim@Example.com ' });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ success: true, data: null });
    const again = await subscribe({ email: 'rahim@example.com' });
    expect(again.status).toBe(201);
    expect(again.body).toEqual(first.body);
    const docs = await NewsletterSubscriber.find().lean();
    expect(docs.map((d) => d.email)).toEqual(['rahim@example.com']);
  });

  it('stores a phone number once, without spaces or dashes; email and phone side by side', async () => {
    expect((await subscribe({ phone: '+880 1712-345678' })).status).toBe(201);
    expect((await subscribe({ phone: '+8801712345678' })).status).toBe(201);
    expect((await subscribe({ phone: '01812 345678' })).status).toBe(201);
    expect((await subscribe({ email: 'a@example.com' })).status).toBe(201);
    const docs = await NewsletterSubscriber.find().sort({ createdAt: 1 }).lean();
    expect(docs.map(({ email, phone }) => ({ email, phone }))).toEqual([
      { email: undefined, phone: '+8801712345678' },
      { email: undefined, phone: '01812345678' },
      { email: 'a@example.com', phone: undefined },
    ]);
  });

  it('needs exactly one valid email or phone', async () => {
    expect((await subscribe({ phone: '12' })).status).toBe(400);
    expect((await subscribe({ phone: 'call me' })).status).toBe(400);
    expect((await subscribe({ email: 'a@example.com', phone: '01712345678' })).status).toBe(400);
    expect((await subscribe({})).status).toBe(400);
    expect((await subscribe({ phone: { $ne: '' } })).status).toBe(400);
    expect(await NewsletterSubscriber.countDocuments()).toBe(0);
  });

  it('refuses an invalid address, extra fields, operators and an untrusted origin', async () => {
    expect((await subscribe({ email: 'not-an-email' })).status).toBe(400);
    expect((await subscribe({ email: 'a@example.com', role: 'admin' })).status).toBe(400);
    expect((await subscribe({ email: { $gt: '' } })).status).toBe(400);
    const foreign = await request(app)
      .post(SUBSCRIBE)
      .set('Origin', 'https://evil.example')
      .send({ email: 'a@example.com' });
    expect(foreign.status).toBe(403);
    expect(await NewsletterSubscriber.countDocuments()).toBe(0);
  });

  it('is refused while the sign-up is turned off in the settings', async () => {
    const admin = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.ADMIN });
    const off = await admin.patch('/api/v1/admin/settings', {
      homeNewsletter: { enabled: false },
    });
    expect(off.status).toBe(200);
    const res = await subscribe({ email: 'a@example.com' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('NEWSLETTER_DISABLED');
    expect(await NewsletterSubscriber.countDocuments()).toBe(0);
  });

  it('is rate limited per IP', async () => {
    const limited = createTestApp({ newsletterRateLimit: { windowMs: 60_000, limit: 2 } });
    expect((await subscribe({ email: 'a@example.com' }, limited)).status).toBe(201);
    expect((await subscribe({ email: 'b@example.com' }, limited)).status).toBe(201);
    expect((await subscribe({ email: 'c@example.com' }, limited)).status).toBe(429);
  });
});

describe('GET /admin/newsletter/subscribers', () => {
  beforeEach(async () => {
    for (const body of [
      { email: 'a@example.com' },
      { email: 'b@shop.test' },
      { email: 'c@example.com' },
    ]) {
      expect((await subscribe(body)).status).toBe(201);
    }
  });

  it('lists subscribers newest first, paginated, with a search', async () => {
    const admin = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.ADMIN });
    const res = await admin.get(`${ADMIN_LIST}?limit=2`);
    expect(res.status).toBe(200);
    expect(res.body.data.map((s) => s.email)).toEqual(['c@example.com', 'b@shop.test']);
    expect(res.body.data[0]).toEqual({
      id: expect.any(String),
      email: 'c@example.com',
      phone: null,
      createdAt: expect.any(String),
    });
    expect(res.body.meta).toMatchObject({ page: 1, limit: 2, total: 3, hasNextPage: true });
    const search = await admin.get(`${ADMIN_LIST}?q=${encodeURIComponent('SHOP.')}`);
    expect(search.body.data.map((s) => s.email)).toEqual(['b@shop.test']);
    // The search is literal text, never a pattern.
    const pattern = await admin.get(`${ADMIN_LIST}?q=${encodeURIComponent('.*')}`);
    expect(pattern.body.data).toEqual([]);
    expect((await admin.get(`${ADMIN_LIST}?limit=101`)).status).toBe(400);
    // Phone numbers: searched without spaces or dashes.
    expect((await subscribe({ phone: '+880 1712-345678' })).status).toBe(201);
    const byPhone = await admin.get(`${ADMIN_LIST}?q=${encodeURIComponent('1712 345')}`);
    expect(byPhone.body.data).toEqual([
      expect.objectContaining({ email: null, phone: '+8801712345678' }),
    ]);
    expect((await admin.get(`${ADMIN_LIST}?sort=email`)).status).toBe(400);
  });

  it('needs customer:read (401 signed out, 403 without it, 403 for customers)', async () => {
    expect((await request(app).get(ADMIN_LIST)).status).toBe(401);
    const catalog = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.CATALOG_MANAGER });
    expect((await catalog.get(ADMIN_LIST)).status).toBe(403);
    const customer = await signedInCustomer(app);
    expect((await customer.get(ADMIN_LIST)).status).toBe(403);
    const support = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPPORT });
    expect((await support.get(ADMIN_LIST)).status).toBe(200);
  });
});
