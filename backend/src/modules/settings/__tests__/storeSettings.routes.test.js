import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { AuditLog } from '../../audit/auditLog.model.js';
import { Media } from '../../media/media.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { Setting } from '../setting.model.js';
import { storedFiles, testImage } from '../../../../tests/helpers/catalogue.js';
import { signedInCustomer } from '../../../../tests/helpers/commerce.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';
import { createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';

// Store identity (settings group `general`, API name `store`): site title, description, logo,
// header announcement, footer and contact details, edited in /admin/settings.

useTestDatabase();
const app = createTestApp();

const SETTINGS = '/api/v1/admin/settings';
const PUBLIC = '/api/v1/settings/public';
let admin;

beforeEach(async () => {
  await seedSystemRoles();
  admin = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.ADMIN });
});

const save = (as, store) => as.patch(SETTINGS, { store });
const publicStore = async () => (await request(app).get(PUBLIC)).body.data.store;
const upload = async (as = admin) =>
  (await as.upload('/api/v1/admin/media', await testImage())).body.data.media;

const IDENTITY = {
  storeName: 'Sajeeb Shop',
  description: 'Everyday essentials, delivered across Bangladesh.',
  announcement: 'Free delivery in Dhaka this week',
  footerText: 'Made with care in Dhaka.\nQuality you can trust.',
  shippingTitle: 'Delivery & returns',
  shippingText: 'Dhaka: 1–2 days.\nReturns within 7 days.',
  copyright: '© 2026 Sajeeb Shop Ltd. All rights reserved.',
  supportEmail: 'Help@Example.com',
  supportPhone: '+880 1700-000000',
  address: 'House 1, Road 2\nDhaka 1207',
};

describe('public store settings', () => {
  it('a fresh installation gets the defaults, without authentication', async () => {
    const res = await request(app).get(PUBLIC);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.body.data.store).toEqual({
      storeName: '',
      description: '',
      logo: null,
      announcement: 'Delivery options and fees shown at checkout · 30-day returns',
      footerText:
        'Considered essentials for wardrobe and home, chosen for their materials and made to last.',
      shippingTitle: 'Shipping & returns',
      shippingText:
        'Delivery options, fees and estimated delivery times are shown at checkout, before you place your order.\nFree returns within 30 days of delivery, in original condition.',
      copyright: '',
      supportEmail: '',
      supportPhone: '',
      address: '',
    });
  });

  it('exposes only the store identity (never admin settings or who edited them)', async () => {
    await admin.patch(SETTINGS, { customerAccounts: { requireEmailVerification: true } });
    await save(admin, { storeName: 'Sajeeb Shop' });
    const body = JSON.stringify((await request(app).get(PUBLIC)).body);
    expect(body).not.toMatch(/requireEmailVerification|updatedBy|updatedAt|customerAccounts/);
  });
});

describe('editing the store identity', () => {
  it('saves every field, normalises the email and shows the result publicly at once', async () => {
    const res = await save(admin, IDENTITY);
    expect(res.status).toBe(200);
    expect(res.body.data.settings.store).toMatchObject({
      ...IDENTITY,
      supportEmail: 'help@example.com',
      logo: null,
      updatedBy: { id: admin.userId.toString() },
    });
    expect(await publicStore()).toMatchObject({ ...IDENTITY, supportEmail: 'help@example.com' });

    // A partial update keeps the other fields; an empty announcement hides the bar.
    await save(admin, { announcement: '' });
    expect(await publicStore()).toMatchObject({ storeName: 'Sajeeb Shop', announcement: '' });
  });

  it('uploads, replaces and removes the logo; unused images are deleted', async () => {
    const first = await upload();
    let res = await save(admin, { logoId: first.id });
    expect(res.status).toBe(200);
    expect(res.body.data.settings.store.logo).toMatchObject({ mediaId: first.id, url: first.url });
    expect((await publicStore()).logo).toMatchObject({ mediaId: first.id, url: first.url });
    const doc = await Setting.findOne({ key: 'general' }).lean();
    expect((await Media.findById(first.id).lean()).usage).toEqual([
      { entityType: 'setting', entityId: doc._id },
    ]);

    const second = await upload();
    res = await save(admin, { logoId: second.id });
    expect(res.body.data.settings.store.logo.mediaId).toBe(second.id);
    expect(await Media.exists({ _id: first.id })).toBeNull(); // released and deleted

    res = await save(admin, { logoId: null });
    expect(res.body.data.settings.store.logo).toBeNull();
    expect(await Media.exists({ _id: second.id })).toBeNull();
    // Their files are gone (the uploads directory is shared with other test files).
    const fileOf = (media) => media.url.split('/').pop();
    const files = await storedFiles();
    expect(files).not.toContain(fileOf(first));
    expect(files).not.toContain(fileOf(second));
  });

  it('refuses a logo id that is not an uploaded image', async () => {
    const res = await save(admin, { logoId: 'a'.repeat(24) });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    expect((await publicStore()).logo).toBeNull();
  });

  it('validates every field; nothing is saved on error (no mass assignment)', async () => {
    for (const store of [
      { storeName: 'x'.repeat(61) },
      { storeName: 'Two\nlines' },
      { announcement: 'x'.repeat(161) },
      { description: 'x'.repeat(301) },
      { footerText: 'x'.repeat(501) },
      { shippingTitle: 'x'.repeat(41) },
      { shippingTitle: 'Two\nlines' },
      { shippingText: 'x'.repeat(601) },
      { supportEmail: 'not-an-email' },
      { supportPhone: 'call me' },
      { copyright: 'bad\u0007bell' },
      { storeName: 42 },
      { logo: { url: 'https://evil.example/x.png' } },
      { theme: 'dark' },
      {},
    ]) {
      const res = await save(admin, store);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await publicStore()).toMatchObject({ storeName: '' });
  });

  it('text is stored as plain text (markup is not interpreted by the API)', async () => {
    await save(admin, { storeName: '<b>Shop</b>' });
    expect((await publicStore()).storeName).toBe('<b>Shop</b>');
  });

  it('only staff with settings:update may edit; others are refused', async () => {
    for (const slug of [
      SYSTEM_ROLES.ORDER_MANAGER,
      SYSTEM_ROLES.SUPPORT,
      SYSTEM_ROLES.CATALOG_MANAGER,
    ]) {
      const staff = await signedInAccount(app, { roleSlug: slug });
      expect((await save(staff, { storeName: 'Hijacked' })).status).toBe(403);
    }
    const customer = await signedInCustomer(app);
    expect((await save(customer, { storeName: 'Hijacked' })).status).toBe(403);
    // Anonymous: no session.
    expect(
      (
        await request(app)
          .patch(SETTINGS)
          .send({ store: { storeName: 'x' } })
      ).status,
    ).toBe(401);
    expect((await publicStore()).storeName).toBe('');
  });

  it('audits each changed field with before and after; unchanged fields are not audited', async () => {
    await save(admin, { storeName: 'Sajeeb Shop', announcement: 'Hello' });
    await save(admin, { storeName: 'Sajeeb Shop' }); // no change
    const logo = await upload();
    await save(admin, { logoId: logo.id });
    const entries = await AuditLog.find({ action: 'settings.updated' }).sort({ _id: 1 }).lean();
    expect(entries.map((e) => [e.metadata.setting, e.metadata.before, e.metadata.after])).toEqual([
      ['storeName', '', 'Sajeeb Shop'],
      ['announcement', 'Delivery options and fees shown at checkout · 30-day returns', 'Hello'],
      ['logo', null, logo.id],
    ]);
    expect(entries.every((e) => e.metadata.key === 'general' && e.targetType === 'setting')).toBe(
      true,
    );
  });
});

describe('image optimisation setting', () => {
  it('is OFF with quality 75 by default, and public (the shop builds the image URLs)', async () => {
    const res = await request(app).get(PUBLIC);
    expect(res.body.data.imageOptimization).toEqual({ enabled: false, quality: 75 });
  });

  it('an admin turns it on and sets the quality; each change is audited', async () => {
    const res = await admin.patch(SETTINGS, { imageOptimization: { enabled: true, quality: 60 } });
    expect(res.status).toBe(200);
    expect(res.body.data.settings.imageOptimization).toMatchObject({ enabled: true, quality: 60 });
    expect((await request(app).get(PUBLIC)).body.data.imageOptimization).toEqual({
      enabled: true,
      quality: 60,
    });
    const entries = await AuditLog.find({ 'metadata.key': 'image_optimization' }).lean();
    expect(entries.map((e) => [e.metadata.setting, e.metadata.after]).sort()).toEqual([
      ['enabled', true],
      ['quality', 60],
    ]);
  });

  it('validates the values; a customer cannot change it', async () => {
    for (const imageOptimization of [
      { quality: 29 },
      { quality: 101 },
      { quality: 70.5 },
      { enabled: 'on' },
      { formats: ['avif'] },
    ]) {
      const res = await admin.patch(SETTINGS, { imageOptimization });
      expect(res.status, JSON.stringify(imageOptimization)).toBe(400);
    }
    const customer = await signedInCustomer(app);
    expect((await customer.patch(SETTINGS, { imageOptimization: { enabled: true } })).status).toBe(
      403,
    );
  });
});
