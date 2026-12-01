import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { User } from '../user.model.js';
import {
  browser,
  createTestApp,
  PASSWORD,
  registration,
} from '../../../../tests/helpers/testClient.js';
import { setEmailVerificationRequired } from '../../../../tests/helpers/settings.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { tokenFromEmail, useTestMailer } from '../../../../tests/helpers/testMailer.js';

useTestDatabase();
// These tests exercise the verification flow: run them with verification required (the
// default, OFF, is covered in settings.routes.test.js).
beforeEach(() => setEmailVerificationRequired(true));
const mail = useTestMailer();
const app = createTestApp();

async function customer(email, name = 'Customer') {
  const client = browser(app);
  await client.post('/api/v1/auth/register', registration({ email, name }));
  const [message] = await mail.inbox(email);
  await client.post('/api/v1/auth/verify-email', { token: tokenFromEmail(message) });
  const res = await client.post('/api/v1/auth/login', { email, password: PASSWORD });
  expect(res.status).toBe(200);
  return client;
}

const address = (overrides = {}) => ({
  fullName: 'Ada Lovelace',
  phone: '+44 20 7946 0958',
  line1: '12 St James Square',
  city: 'London',
  state: 'Greater London',
  postalCode: 'SW1Y 4JH',
  country: 'gb',
  ...overrides,
});

describe('authorization', () => {
  it.each([
    ['get', '/api/v1/account/profile'],
    ['patch', '/api/v1/account/profile'],
    ['get', '/api/v1/account/addresses'],
    ['post', '/api/v1/account/addresses'],
  ])('%s %s requires a signed-in customer (401)', async (method, path) => {
    const res = await request(app)[method](path).set('Origin', 'http://localhost:5173').send({});
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });
});

describe('profile', () => {
  it('returns and updates the allowed profile fields', async () => {
    const client = await customer('ada@example.com', 'Ada');
    const before = await client.get('/api/v1/account/profile');
    expect(before.body.data.user).toMatchObject({
      name: 'Ada',
      email: 'ada@example.com',
      phone: null,
    });

    const res = await client.patch('/api/v1/account/profile', {
      name: 'Ada King',
      phone: '+44 20 7946 0000',
      marketingOptIn: true,
    });
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({
      name: 'Ada King',
      phone: '+44 20 7946 0000',
      marketingOptIn: true,
    });
    const cleared = await client.patch('/api/v1/account/profile', { phone: '' });
    expect(cleared.body.data.user.phone).toBeNull();
  });

  it.each([
    [{ email: 'new@example.com' }],
    [{ status: 'suspended' }],
    [{ accountType: 'staff' }],
    [{ role: '507f1f77bcf86cd799439011' }],
    [{ emailVerifiedAt: null }],
    [{ name: 'Ok', permissions: ['product:update'] }],
  ])('refuses to change protected fields %j', async (body) => {
    const client = await customer('ada@example.com');
    const res = await client.patch('/api/v1/account/profile', body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const user = await User.findOne({ email: 'ada@example.com' });
    expect(user).toMatchObject({ accountType: 'customer', status: 'active', role: null });
    expect(user.emailVerifiedAt).toBeInstanceOf(Date);
  });

  it('validates input', async () => {
    const client = await customer('ada@example.com');
    const res = await client.patch('/api/v1/account/profile', { name: '', phone: 'call me' });
    expect(res.body.error.details.map((d) => d.path).sort()).toEqual(['body.name', 'body.phone']);
    expect((await client.patch('/api/v1/account/profile', {})).status).toBe(400);
  });
});

describe('addresses', () => {
  it('creates, lists, updates and deletes addresses', async () => {
    const client = await customer('ada@example.com');
    const created = await client.post('/api/v1/account/addresses', address());
    expect(created.status).toBe(201);
    expect(created.body.data.address).toMatchObject({
      fullName: 'Ada Lovelace',
      country: 'GB',
      line2: null,
      isDefault: true, // the first address becomes the default
    });
    const { id } = created.body.data.address;

    const updated = await client.patch(`/api/v1/account/addresses/${id}`, {
      line2: 'Flat 3',
      city: 'Westminster',
    });
    expect(updated.body.data.address).toMatchObject({ line2: 'Flat 3', city: 'Westminster' });
    const clearedLine2 = await client.patch(`/api/v1/account/addresses/${id}`, { line2: '' });
    expect(clearedLine2.body.data.address.line2).toBeNull();

    const list = await client.get('/api/v1/account/addresses');
    expect(list.body.data.addresses).toHaveLength(1);

    expect((await client.delete(`/api/v1/account/addresses/${id}`)).status).toBe(204);
    expect((await client.get('/api/v1/account/addresses')).body.data.addresses).toEqual([]);
  });

  it('keeps exactly one default address', async () => {
    const client = await customer('ada@example.com');
    const a = (await client.post('/api/v1/account/addresses', address({ line1: 'A street' }))).body
      .data.address;
    const b = (
      await client.post(
        '/api/v1/account/addresses',
        address({ line1: 'B street', isDefault: true }),
      )
    ).body.data.address;
    const c = (await client.post('/api/v1/account/addresses', address({ line1: 'C street' }))).body
      .data.address;
    const defaults = async () =>
      (await client.get('/api/v1/account/addresses')).body.data.addresses
        .filter((x) => x.isDefault)
        .map((x) => x.id);

    expect(await defaults()).toEqual([b.id]);
    const res = await client.post(`/api/v1/account/addresses/${c.id}/default`);
    expect(res.status).toBe(200);
    expect(await defaults()).toEqual([c.id]);

    // Deleting the default promotes another address.
    await client.delete(`/api/v1/account/addresses/${c.id}`);
    expect(await defaults()).toEqual([a.id]);
  });

  it('rejects invalid addresses with field details', async () => {
    const client = await customer('ada@example.com');
    const res = await client.post('/api/v1/account/addresses', {
      ...address({ postalCode: '!', country: 'Britain', phone: '12' }),
      isDefault: 'yes',
      user: '507f1f77bcf86cd799439011',
    });
    expect(res.status).toBe(400);
    const paths = res.body.error.details.map((d) => d.path);
    expect(paths).toEqual(
      expect.arrayContaining(['body.postalCode', 'body.country', 'body.phone', 'body.isDefault']),
    );
    const badId = await client.patch('/api/v1/account/addresses/not-an-id', { city: 'X' });
    expect(badId.status).toBe(400);
  });

  it('allows at most 10 addresses', async () => {
    const client = await customer('ada@example.com');
    for (let i = 0; i < 10; i += 1) {
      expect(
        (await client.post('/api/v1/account/addresses', address({ line1: `${i} Road` }))).status,
      ).toBe(201);
    }
    const res = await client.post('/api/v1/account/addresses', address());
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ADDRESS_LIMIT_REACHED');
  });

  it("a customer can never read, change, delete or default another customer's address", async () => {
    const ada = await customer('ada@example.com', 'Ada');
    const eve = await customer('eve@example.com', 'Eve');
    const adaAddress = (await ada.post('/api/v1/account/addresses', address())).body.data.address;
    await eve.post('/api/v1/account/addresses', address({ fullName: 'Eve', line1: 'Eve Street' }));

    const list = await eve.get('/api/v1/account/addresses');
    expect(list.body.data.addresses.map((a) => a.fullName)).toEqual(['Eve']);

    const attempts = [
      await eve.patch(`/api/v1/account/addresses/${adaAddress.id}`, { city: 'Hacked' }),
      await eve.delete(`/api/v1/account/addresses/${adaAddress.id}`),
      await eve.post(`/api/v1/account/addresses/${adaAddress.id}/default`),
    ];
    for (const res of attempts) {
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('ADDRESS_NOT_FOUND');
    }

    const stored = (await User.findOne({ email: 'ada@example.com' })).addresses;
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ city: 'London', isDefault: true });
  });
});
