import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS } from '@shop/shared/constants/audit';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { DEFAULT_SETTINGS, SETTING_KEYS } from '@shop/shared/constants/settings';
import { AuditLog } from '../../audit/auditLog.model.js';
import { Order } from '../../orders/order.model.js';
import { seedPaymentMethods } from '../../payments/paymentMethods.service.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { Setting } from '../../settings/setting.model.js';
import { OrderLimitCounter } from '../orderLimitCounter.model.js';
import { counterKey } from '../orderLimits.service.js';
import { ORIGIN, createTestApp, parseSetCookies } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';
import {
  newAddress,
  sellableProduct,
  shippingMethod,
  signedInCustomer,
  stockOf,
} from '../../../../tests/helpers/commerce.js';

// The order limit (`order_limits`): at most N orders per browser (device cookie) and/or IP
// address in a rolling window, guest and account orders together, enforced in the order's
// transaction. This app tracks clients (createTestApp turns it off elsewhere) and trusts one
// proxy, so X-Forwarded-For sets the client IP.

useTestDatabase();
const app = createTestApp({ orderLimits: true, trustProxy: 1 });

const DEVICE_A = 'a'.repeat(32);
const DEVICE_B = 'b'.repeat(32);
const IP_1 = '203.0.113.10';
const IP_2 = '198.51.100.20';
const HOUR = 3600 * 1000;

let tee;
beforeEach(async () => {
  await seedPaymentMethods();
  tee = await sellableProduct({
    name: 'Tee',
    variants: [{ sku: 'TEE-1', price: 2500, stock: 50 }],
  });
  await shippingMethod();
});

const setLimits = (value = {}) =>
  Setting.updateOne(
    { key: SETTING_KEYS.ORDER_LIMITS },
    { $set: { value: { ...DEFAULT_SETTINGS[SETTING_KEYS.ORDER_LIMITS], ...value } } },
    { upsert: true },
  );

const guestBody = (extra = {}) => ({
  items: [{ slug: tee.slug, sku: 'TEE-1', quantity: 1 }],
  address: newAddress({ fullName: 'Rahim Uddin', phone: '+880 1712-345678' }),
  shippingMethod: 'standard',
  expectedTotal: 3000, // 2500 + 500 shipping
  ...extra,
});

/** A guest order from a browser (device cookie, or none) and an IP address. */
const guest = ({ device = DEVICE_A, ip = IP_1, key = randomUUID(), body = guestBody() } = {}) => {
  const req = request(app)
    .post('/api/v1/orders/guest')
    .set('Origin', ORIGIN)
    .set('Idempotency-Key', key)
    .set('X-Forwarded-For', ip);
  if (device) req.set('Cookie', `shop_device=${device}`);
  return req.send(body);
};

/** Adds the browser's device cookie to a signed-in customer's request (session cookie kept). */
const fromDevice = (req, device) =>
  req.set('Cookie', `${req.get('Cookie')}; shop_device=${device}`);

/** An account order from a browser: the cart is emptied and filled with one tee first. */
async function accountOrder(customer, { ip = IP_1, device = DEVICE_A } = {}) {
  await customer.delete('/api/v1/cart');
  const add = await customer.post('/api/v1/cart/items', {
    slug: tee.slug,
    sku: 'TEE-1',
    quantity: 1,
  });
  expect(add.status).toBe(200);
  return fromDevice(
    customer
      .post('/api/v1/orders', {
        address: newAddress({ country: 'US', state: 'NY', city: 'New York', postalCode: '10001' }),
        shippingMethod: 'standard',
        expectedTotal: 3000,
      })
      .set('Idempotency-Key', randomUUID())
      .set('X-Forwarded-For', ip),
    device,
  );
}

const expectLimited = (res, from) => {
  expect(res.status).toBe(429);
  expect(res.body.error.code).toBe('ORDER_LIMIT_REACHED');
  expect(res.body.error.message).toMatch(
    new RegExp(`limit of 2 orders in 24 hours ${from}\\. You can order again in about`),
  );
};

describe('order limit: by browser (the default)', () => {
  it('allows 2 orders per browser in 24 hours, then refuses with when to try again', async () => {
    expect((await guest()).status).toBe(201);
    const second = Date.now();
    expect((await guest()).status).toBe(201);
    const third = await guest();
    expectLimited(third, 'from this browser');
    expect(third.body.error.message).toMatch(/in about 24 hours/);
    const [detail] = third.body.error.details;
    expect(detail).toMatchObject({ basis: 'device', maxOrders: 2, windowHours: 24 });
    // The first order leaves the window first: about 24 hours after it was placed.
    const retryAt = new Date(detail.retryAt).getTime();
    expect(retryAt).toBeGreaterThan(Date.now() + 23.9 * HOUR);
    expect(retryAt).toBeLessThanOrEqual(second + 24 * HOUR);
    // Nothing of the refused order was kept.
    expect(await Order.countDocuments()).toBe(2);
    expect(await stockOf(tee._id, 'TEE-1')).toBe(48);
  });

  it('does not count other browsers on the same IP address', async () => {
    await guest();
    await guest();
    expect((await guest({ device: DEVICE_B })).status).toBe(201);
    expect((await guest({ device: DEVICE_B })).status).toBe(201);
    expectLimited(await guest({ device: DEVICE_B }), 'from this browser');
  });

  it('gives a browser without the cookie a new one (httpOnly, SameSite=Strict, order routes only)', async () => {
    const res = await guest({ device: null });
    expect(res.status).toBe(201);
    const cookie = parseSetCookies(res).shop_device;
    expect(cookie.value).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(cookie.attributes).toEqual(
      expect.arrayContaining(['httponly', 'samesite=strict', 'path=/api/v1/orders']),
    );
    // A malformed id is replaced.
    const forged = await guest({ device: 'not-a-device-id' });
    expect(parseSetCookies(forged).shop_device.value).toMatch(/^[A-Za-z0-9_-]{32}$/);
    // A known browser keeps its id (no new cookie).
    expect(parseSetCookies(await guest()).shop_device).toBeUndefined();
  });

  it('counts account and guest orders from one browser together', async () => {
    const customer = await signedInCustomer(app);
    expect((await accountOrder(customer)).status).toBe(201);
    // The same browser, now ordering as a guest.
    const asGuest = await fromDevice(
      customer
        .post('/api/v1/orders/guest', guestBody())
        .set('Idempotency-Key', randomUUID())
        .set('X-Forwarded-For', IP_1),
      DEVICE_A,
    );
    expect(asGuest.status).toBe(201);
    expectLimited(await accountOrder(customer), 'from this browser');
    // The refused account order leaves the cart as it was.
    const cart = await customer.get('/api/v1/cart');
    expect(cart.body.data.cart.items).toHaveLength(1);
  });

  it('limits account orders on their own', async () => {
    const customer = await signedInCustomer(app);
    expect((await accountOrder(customer)).status).toBe(201);
    expect((await accountOrder(customer)).status).toBe(201);
    expectLimited(await accountOrder(customer), 'from this browser');
    // Another customer (another browser) on the same IP address can still order.
    const other = await signedInCustomer(app);
    expect((await accountOrder(other, { device: DEVICE_B })).status).toBe(201);
  });
});

describe('order limit: by IP address', () => {
  beforeEach(() => setLimits({ mode: 'ip' }));

  it('counts every browser on one IP address, and not other IP addresses', async () => {
    expect((await guest({ device: DEVICE_A })).status).toBe(201);
    expect((await guest({ device: DEVICE_B })).status).toBe(201);
    expectLimited(await guest({ device: null }), 'from this internet connection');
    expect((await guest({ ip: IP_2 })).status).toBe(201);
  });

  it('applies to account orders too', async () => {
    const customer = await signedInCustomer(app);
    await guest({ device: DEVICE_B });
    expect((await accountOrder(customer)).status).toBe(201);
    expectLimited(await accountOrder(customer), 'from this internet connection');
    expect((await accountOrder(customer, { ip: IP_2 })).status).toBe(201);
  });
});

describe('order limit: by browser and IP address', () => {
  beforeEach(() => setLimits({ mode: 'both' }));

  it('refuses when the browser has reached the limit, from any IP address', async () => {
    await guest({ ip: IP_1 });
    await guest({ ip: IP_2 });
    expectLimited(await guest({ ip: '192.0.2.30' }), 'from this browser');
  });

  it('refuses when the IP address has reached the limit, from any browser', async () => {
    await guest({ device: DEVICE_A });
    await guest({ device: DEVICE_B });
    expectLimited(await guest({ device: null }), 'from this internet connection');
  });
});

describe('order limit: window, settings and what counts', () => {
  it('counts a rolling window: orders older than it no longer count', async () => {
    await guest();
    await guest();
    expectLimited(await guest(), 'from this browser');
    // Both orders were placed 25 hours ago.
    await OrderLimitCounter.updateOne(
      { key: counterKey('device', DEVICE_A) },
      { $set: { hits: [new Date(Date.now() - 25 * HOUR), new Date(Date.now() - 25 * HOUR)] } },
    );
    expect((await guest()).status).toBe(201);
  });

  it('says when one more order fits: when the oldest order in the window leaves it', async () => {
    await OrderLimitCounter.create({
      key: counterKey('device', DEVICE_A),
      hits: [new Date(Date.now() - 23.5 * HOUR), new Date(Date.now() - HOUR)],
      expiresAt: new Date(Date.now() + 100 * HOUR),
    });
    const res = await guest();
    expect(res.body.error.message).toMatch(/You can order again in about 30 minutes\./);
  });

  it('uses the configured number of orders and window', async () => {
    await setLimits({ maxOrders: 3, windowHours: 1 });
    for (let i = 0; i < 3; i += 1) expect((await guest()).status).toBe(201);
    const res = await guest();
    expect(res.status).toBe(429);
    expect(res.body.error.message).toMatch(/limit of 3 orders in 1 hour from this browser/);
  });

  it('limits nothing when it is switched off', async () => {
    await setLimits({ enabled: false });
    for (let i = 0; i < 4; i += 1) expect((await guest()).status).toBe(201);
    expect(await OrderLimitCounter.countDocuments()).toBe(0);
  });

  it('does not count a retried order (same Idempotency-Key) or a refused order', async () => {
    const key = randomUUID();
    expect((await guest({ key })).status).toBe(201);
    expect((await guest({ key })).status).toBe(200); // the same order, replayed
    // Refused (the total changed): not counted.
    expect((await guest({ body: guestBody({ expectedTotal: 1 }) })).status).toBe(409);
    expect((await guest()).status).toBe(201);
    expectLimited(await guest(), 'from this browser');
  });

  it('stores neither the device id nor the IP address in its counters', async () => {
    await setLimits({ mode: 'both' });
    await guest();
    const stored = JSON.stringify(await OrderLimitCounter.find().lean());
    expect(stored).not.toContain(DEVICE_A);
    expect(stored).not.toContain(IP_1);
    expect(await OrderLimitCounter.countDocuments()).toBe(2);
  });
});

describe('order limit: concurrent orders', () => {
  it('lets exactly the limit through when one browser sends several orders at once', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => guest()));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 201, 429, 429, 429]);
    expect(await Order.countDocuments()).toBe(2);
    const counter = await OrderLimitCounter.findOne({ key: counterKey('device', DEVICE_A) });
    expect(counter.hits).toHaveLength(2);
    expect(await stockOf(tee._id, 'TEE-1')).toBe(48);
  });

  it('holds by IP address too, across browsers', async () => {
    await setLimits({ mode: 'ip', maxOrders: 3 });
    const devices = ['c', 'd', 'e', 'f', 'g', 'h'].map((c) => c.repeat(32));
    const results = await Promise.all(devices.map((device) => guest({ device })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status === 429)).toHaveLength(3);
    expect(await Order.countDocuments()).toBe(3);
  });
});

describe('order limit settings (admin)', () => {
  let admin;
  beforeEach(async () => {
    await seedSystemRoles();
    admin = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPER_ADMIN });
  });

  it('shows the defaults: on, 2 orders per browser in 24 hours (never public)', async () => {
    const res = await admin.get('/api/v1/admin/settings');
    expect(res.body.data.settings.orderLimits).toMatchObject({
      enabled: true,
      maxOrders: 2,
      windowHours: 24,
      mode: 'device',
    });
    const pub = await request(app).get('/api/v1/settings/public');
    expect(JSON.stringify(pub.body)).not.toMatch(/orderLimits|maxOrders/);
  });

  it('saves a change, audits each field and applies it to the next order', async () => {
    const res = await admin.patch('/api/v1/admin/settings', {
      orderLimits: { maxOrders: 1, mode: 'both' },
    });
    expect(res.status).toBe(200);
    expect(res.body.data.settings.orderLimits).toMatchObject({ maxOrders: 1, mode: 'both' });
    const entries = await AuditLog.find({ action: AUDIT_ACTIONS.SETTINGS_UPDATED }).lean();
    expect(entries.map((e) => e.metadata.setting).sort()).toEqual(['maxOrders', 'mode']);
    expect((await guest()).status).toBe(201);
    expect((await guest()).body.error.code).toBe('ORDER_LIMIT_REACHED');
  });

  it('validates the values', async () => {
    for (const orderLimits of [
      { maxOrders: 0 },
      { maxOrders: 101 },
      { maxOrders: 1.5 },
      { windowHours: 0 },
      { windowHours: 169 },
      { mode: 'cookie' },
      { enabled: 'yes' },
      { other: 1 },
    ]) {
      const res = await admin.patch('/api/v1/admin/settings', { orderLimits });
      expect(res.status, JSON.stringify(orderLimits)).toBe(400);
    }
  });

  it('needs settings:update', async () => {
    const support = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPPORT });
    const res = await support.patch('/api/v1/admin/settings', { orderLimits: { maxOrders: 5 } });
    expect(res.status).toBe(403);
  });
});
