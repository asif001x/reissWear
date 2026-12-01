import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { AuditLog } from '../../audit/auditLog.model.js';
import { InventoryMovement } from '../../inventory/inventoryMovement.model.js';
import { PaymentMethod } from '../../payments/paymentMethod.model.js';
import { PaymentSubmission } from '../../payments/paymentSubmission.model.js';
import { seedPaymentMethods } from '../../payments/paymentMethods.service.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { DEFAULT_GUEST_RATE_LIMITS } from '../../../middleware/rateLimiters.js';
import { Order } from '../order.model.js';
import { ORIGIN, createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';
import {
  newAddress,
  sellableProduct,
  shippingMethod,
  signedInCustomer,
  stockOf,
} from '../../../../tests/helpers/commerce.js';

// Guest checkout (no account): POST /checkout/guest/quote, POST /orders/guest, the order's
// private key (X-Order-Key), lookup by number + phone, payment submissions and cancellation.

useTestDatabase();
const app = createTestApp();

let tee;
let admin;
beforeEach(async () => {
  await seedSystemRoles();
  await seedPaymentMethods();
  admin = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.ADMIN });
  tee = await sellableProduct({ name: 'Tee', variants: [{ sku: 'TEE-1', price: 2500, stock: 5 }] });
  await shippingMethod();
});

// A browser without any session (the SPA sends its Origin on state-changing requests).
const post = (path, body, headers = {}) => {
  const req = request(app).post(path).set('Origin', ORIGIN);
  for (const [k, v] of Object.entries(headers)) req.set(k, v);
  return req.send(body);
};
const get = (path, key) => {
  const req = request(app).get(path);
  return key ? req.set('X-Order-Key', key) : req;
};

const items = (quantity = 2) => [{ slug: tee.slug, sku: 'TEE-1', quantity }];
const address = () =>
  newAddress({ fullName: 'Rahim Uddin', phone: '+880 1712-345678', country: 'GB' });
const body = (extra = {}) => ({
  items: items(),
  address: address(),
  shippingMethod: 'standard',
  expectedTotal: 5500, // 2 × 2500 + 500 shipping
  ...extra,
});
const placeGuest = (b = body(), key = randomUUID()) =>
  post('/api/v1/orders/guest', b, { 'Idempotency-Key': key });

async function placed(b = body()) {
  const res = await placeGuest(b);
  expect(res.status).toBe(201);
  return res.body.data;
}

describe('guest quote', () => {
  it('prices the bag lines with the delivery options, without a session', async () => {
    const res = await post('/api/v1/checkout/guest/quote', {
      items: items(),
      address: address(),
    });
    expect(res.status).toBe(200);
    expect(res.body.data.quote).toMatchObject({
      itemCount: 2,
      totals: { subtotal: 5000 },
      shippingMethods: [expect.objectContaining({ code: 'standard' })],
    });
  });

  it('lists a country’s delivery options before the address is complete', async () => {
    const res = await post('/api/v1/checkout/guest/quote', {
      items: items(),
      country: 'gb',
      shippingMethod: 'standard',
    });
    expect(res.status).toBe(200);
    const { quote } = res.body.data;
    expect(quote.shippingMethods.map((m) => m.code)).toEqual(['standard']);
    expect(quote.totals.grandTotal).toBe(5500);
    expect(quote.issues.map((i) => i.code)).toEqual(['address_required']);
    expect(
      (await post('/api/v1/checkout/guest/quote', { items: items(), country: 'GBR' })).status,
    ).toBe(400);
  });

  it('refuses prices, saved addresses, duplicates and an empty bag', async () => {
    for (const b of [
      { items: [] },
      { items: [...items(), ...items()] },
      { items: [{ ...items()[0], price: 1 }] },
      { items: items(), address: { addressId: 'a'.repeat(24) } },
    ]) {
      expect((await post('/api/v1/checkout/guest/quote', b)).status, JSON.stringify(b)).toBe(400);
    }
  });
});

describe('placing a guest order', () => {
  it('creates the order without an account and returns its private key once', async () => {
    const { order, guestKey } = await placed(body({ email: 'Rahim@Example.com' }));
    expect(guestKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(order).toMatchObject({ status: 'pending', totals: { grandTotal: 5500 } });

    const stored = await Order.findOne({ orderNumber: order.orderNumber })
      .select('+guestKeyHashes')
      .lean();
    expect(stored.user).toBeNull();
    expect(stored.customer).toEqual({
      name: 'Rahim Uddin',
      email: 'rahim@example.com',
      phone: '+880 1712-345678',
    });
    expect(stored.statusHistory[0]).toMatchObject({ actorType: 'guest', actor: null });
    // Only a hash of the key is stored.
    expect(stored.guestKeyHashes).toHaveLength(1);
    expect(JSON.stringify(stored)).not.toContain(guestKey);

    expect(await stockOf(tee._id, 'TEE-1')).toBe(3);
    expect(await InventoryMovement.countDocuments({ 'reference.id': stored._id })).toBe(1);
    const entry = await AuditLog.findOne({ action: 'order.placed' }).lean();
    expect(entry).toMatchObject({ actor: null, actorType: 'anonymous' });
    expect(entry.metadata.guest).toBe(true);
  });

  it('email is optional, and validated when given', async () => {
    const { order } = await placed();
    expect((await Order.findOne({ orderNumber: order.orderNumber }).lean()).customer.email).toBe(
      null,
    );
    expect((await placeGuest(body({ email: 'not-an-email' }))).status).toBe(400);
  });

  it('a retry with the same key creates one order and returns a working key', async () => {
    const key = randomUUID();
    const first = await placeGuest(body(), key);
    const retry = await placeGuest(body(), key);
    expect(first.status).toBe(201);
    expect(retry.status).toBe(200);
    expect(retry.body.data.replayed).toBe(true);
    expect(retry.body.data.order.orderNumber).toBe(first.body.data.order.orderNumber);
    expect(await Order.countDocuments({})).toBe(1);
    expect(await stockOf(tee._id, 'TEE-1')).toBe(3);
    const { orderNumber } = first.body.data.order;
    for (const k of [first.body.data.guestKey, retry.body.data.guestKey]) {
      expect((await get(`/api/v1/orders/guest/${orderNumber}`, k)).status).toBe(200);
    }
    // The same key with another order is refused.
    expect((await placeGuest(body({ items: items(1), expectedTotal: 3000 }), key)).status).toBe(
      409,
    );
  });

  it('checks the total, the stock and the Idempotency-Key like customer orders', async () => {
    expect((await placeGuest(body({ expectedTotal: 100 }))).body.error.code).toBe('PRICE_CHANGED');
    expect(
      (await placeGuest(body({ items: items(9), expectedTotal: 23000 }))).body.error.code,
    ).toBe('INSUFFICIENT_STOCK');
    expect((await post('/api/v1/orders/guest', body())).status).toBe(400);
    expect(await Order.countDocuments({})).toBe(0);
  });

  it('a signed-in staff member orders as a guest; a customer’s session is not used either', async () => {
    const res = await admin
      .post('/api/v1/orders/guest', body())
      .set('Idempotency-Key', randomUUID());
    expect(res.status).toBe(201);
    const stored = await Order.findOne({ orderNumber: res.body.data.order.orderNumber }).lean();
    expect(stored.user).toBeNull();

    const customer = await signedInCustomer(app);
    const mine = await customer
      .post('/api/v1/orders/guest', body())
      .set('Idempotency-Key', randomUUID());
    expect(mine.status).toBe(201);
    expect(
      (await Order.findOne({ orderNumber: mine.body.data.order.orderNumber }).lean()).user,
    ).toBeNull();
    // Customers' own order list does not include it.
    expect((await customer.get('/api/v1/orders')).body.data).toEqual([]);
  });

  it('can be turned off in the settings: 403, nothing is created', async () => {
    expect(
      (
        await admin.patch('/api/v1/admin/settings', {
          customerAccounts: { allowGuestCheckout: false },
        })
      ).status,
    ).toBe(200);
    expect((await get('/api/v1/settings/public')).body.data.checkout).toEqual({
      guestCheckout: false,
    });
    const res = await placeGuest();
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('GUEST_CHECKOUT_DISABLED');
    expect(await Order.countDocuments({})).toBe(0);
    expect(await stockOf(tee._id, 'TEE-1')).toBe(5);

    await admin.patch('/api/v1/admin/settings', { customerAccounts: { allowGuestCheckout: true } });
    expect((await get('/api/v1/settings/public')).body.data.checkout).toEqual({
      guestCheckout: true,
    });
    expect((await placeGuest()).status).toBe(201);
  });
});

describe('reaching a guest order', () => {
  it('only with its key: no key, a wrong key or a customer’s order are the same 404', async () => {
    const { order, guestKey } = await placed();
    const path = `/api/v1/orders/guest/${order.orderNumber}`;
    const res = await get(path, guestKey);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data.order).toMatchObject({
      orderNumber: order.orderNumber,
      statusHistory: [expect.objectContaining({ by: 'customer' })],
      payment: expect.objectContaining({ kind: 'cash_on_delivery' }),
    });
    expect(JSON.stringify(res.body)).not.toMatch(/guestKeyHashes|user/);

    for (const key of [undefined, 'x', 'A'.repeat(43)]) {
      const miss = await get(path, key);
      expect(miss.status).toBe(404);
      expect(miss.body.error.code).toBe('ORDER_NOT_FOUND');
    }
    // Another guest order's key does not open this one.
    const other = await placed(body({ items: items(1), expectedTotal: 3000 }));
    expect((await get(path, other.guestKey)).status).toBe(404);
  });

  it('a customer’s order: number + phone shows its status only, never the order or a key', async () => {
    const customer = await signedInCustomer(app);
    await customer.post('/api/v1/cart/items', { slug: tee.slug, sku: 'TEE-1', quantity: 2 });
    const own = await customer
      .post('/api/v1/orders', {
        address: address(),
        shippingMethod: 'standard',
        expectedTotal: 5500,
        customerNote: 'Ring twice',
      })
      .set('Idempotency-Key', randomUUID());
    expect(own.status).toBe(201);
    const { orderNumber } = own.body.data.order;
    const stored = await Order.findOne({ orderNumber }).lean();
    // Staff move it on: the history shows in the tracking view (dates, no staff or notes).
    await admin.post(`/api/v1/admin/orders/${stored._id}/status`, {
      status: 'confirmed',
      note: 'Called the customer',
    });

    const lookup = await post('/api/v1/orders/guest/lookup', {
      orderNumber: orderNumber.toLowerCase(),
      phone: '01712345678',
    });
    expect(lookup.status).toBe(200);
    expect(lookup.headers['cache-control']).toBe('no-store');
    // Exactly these fields: no name, address, phone, email, items, notes, actors or actions.
    expect(lookup.body.data).toEqual({
      access: 'status',
      tracking: {
        orderNumber,
        placedAt: expect.any(String),
        status: 'confirmed',
        statusHistory: [
          { status: 'pending', at: expect.any(String) },
          { status: 'confirmed', at: expect.any(String) },
        ],
        itemCount: 2,
        grandTotal: 5500,
        currency: 'BDT',
        paymentStatus: 'unpaid',
      },
    });
    const raw = JSON.stringify(lookup.body);
    for (const secret of ['Rahim', 'Gulshan', '1712', 'Ring twice', 'Called', 'TEE-1', '2500']) {
      expect(raw).not.toContain(secret);
    }
    expect(lookup.body.data.guestKey).toBeUndefined();
    const doc = await Order.findOne({ orderNumber }).select('+guestKeyHashes').lean();
    expect(doc.guestKeyHashes ?? []).toEqual([]);

    // A wrong phone is the same 404 as an unknown number.
    const wrong = await post('/api/v1/orders/guest/lookup', {
      orderNumber,
      phone: '01999999999',
    });
    expect([wrong.status, wrong.body.error.code]).toEqual([404, 'ORDER_NOT_FOUND']);
    const unknown = await post('/api/v1/orders/guest/lookup', {
      orderNumber: 'ORD-261130-ZZZZZZ',
      phone: '01712345678',
    });
    expect(unknown.body).toMatchObject({ error: { code: 'ORDER_NOT_FOUND' } });
    expect(Object.keys(wrong.body.error)).toEqual(Object.keys(unknown.body.error));

    // The guest routes (details, cancel, pay) still never open it, with or without a key.
    const path = `/api/v1/orders/guest/${orderNumber}`;
    expect((await get(path)).status).toBe(404);
    expect((await get(path, 'a'.repeat(43))).status).toBe(404);
    const cancel = await post(`${path}/cancel`, {}, { 'X-Order-Key': 'a'.repeat(43) });
    expect(cancel.status).toBe(404);
    expect((await Order.findOne({ orderNumber }).lean()).status).toBe('confirmed');
    // The full order needs the customer's session.
    expect((await request(app).get(`/api/v1/orders/${orderNumber}`)).status).toBe(401);
    expect((await customer.get(`/api/v1/orders/${orderNumber}`)).status).toBe(200);
  });

  it('a paid account order tracks as paid', async () => {
    const customer = await signedInCustomer(app);
    await customer.post('/api/v1/cart/items', { slug: tee.slug, sku: 'TEE-1', quantity: 1 });
    const own = await customer
      .post('/api/v1/orders', {
        address: address(),
        shippingMethod: 'standard',
        expectedTotal: 3000,
      })
      .set('Idempotency-Key', randomUUID());
    const { orderNumber } = own.body.data.order;
    await Order.updateOne({ orderNumber }, { $set: { paymentStatus: 'paid' } });
    const res = await post('/api/v1/orders/guest/lookup', { orderNumber, phone: '+8801712345678' });
    expect(res.body.data.tracking.paymentStatus).toBe('paid');
  });

  it('lookup by number and phone (any format) issues a new key; at most 5 stay valid', async () => {
    const { order, guestKey } = await placed();
    const lookup = (phone) =>
      post('/api/v1/orders/guest/lookup', { orderNumber: order.orderNumber, phone });

    expect((await lookup('+880 1999-999999')).status).toBe(404);
    const res = await lookup('01712345678');
    expect(res.status).toBe(200);
    // A guest order: unchanged, the full order and a new key.
    expect(res.body.data.access).toBe('full');
    expect(res.body.data.order.orderNumber).toBe(order.orderNumber);
    expect(res.body.data.order.shippingAddress).toBeDefined();
    const fresh = res.body.data.guestKey;
    expect(fresh).not.toBe(guestKey);
    expect((await get(`/api/v1/orders/guest/${order.orderNumber}`, fresh)).status).toBe(200);

    // Four more lookups: the first key (oldest of six) stops working.
    for (let i = 0; i < 4; i += 1) expect((await lookup('+8801712345678')).status).toBe(200);
    expect((await get(`/api/v1/orders/guest/${order.orderNumber}`, guestKey)).status).toBe(404);
    expect((await get(`/api/v1/orders/guest/${order.orderNumber}`, fresh)).status).toBe(200);
  });

  it('lookups are rate limited per IP', async () => {
    const limited = createTestApp({
      guestRateLimits: {
        order: { windowMs: 60_000, limit: 100 },
        lookup: { windowMs: 60_000, limit: 2 },
        payment: { windowMs: 60_000, limit: 100 },
      },
    });
    const lookup = () =>
      request(limited)
        .post('/api/v1/orders/guest/lookup')
        .set('Origin', ORIGIN)
        .send({ orderNumber: 'ORD-20261129-ABCDEF', phone: '01712345678' });
    await lookup();
    await lookup();
    const res = await lookup();
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });

  it('the default lookup limit is 10 per 15 minutes per IP (account orders included)', async () => {
    expect(DEFAULT_GUEST_RATE_LIMITS.lookup).toEqual({ windowMs: 15 * 60 * 1000, limit: 10 });
    const limited = createTestApp({ guestRateLimits: DEFAULT_GUEST_RATE_LIMITS });
    const lookup = () =>
      request(limited)
        .post('/api/v1/orders/guest/lookup')
        .set('Origin', ORIGIN)
        .send({ orderNumber: 'ORD-261130-ABCDEF', phone: '01712345678' });
    for (let i = 0; i < 10; i += 1) expect((await lookup()).status).toBe(404);
    expect((await lookup()).status).toBe(429);
  });

  it('the guest can cancel a pending order; the stock is put back', async () => {
    const { order, guestKey } = await placed();
    const cancel = (key) =>
      post(
        `/api/v1/orders/guest/${order.orderNumber}/cancel`,
        { reason: 'Changed my mind' },
        {
          'X-Order-Key': key,
        },
      );
    expect((await cancel('B'.repeat(43))).status).toBe(404);
    const res = await cancel(guestKey);
    expect(res.status).toBe(200);
    expect(res.body.data.order).toMatchObject({
      status: 'cancelled',
      cancellation: { by: 'customer', reason: 'Changed my mind' },
    });
    expect(await stockOf(tee._id, 'TEE-1')).toBe(5);
    const entry = await AuditLog.findOne({ action: 'order.cancelled' }).lean();
    expect(entry).toMatchObject({ actor: null, actorType: 'anonymous' });
  });

  it('staff see guest orders as guests', async () => {
    const { order } = await placed();
    const stored = await Order.findOne({ orderNumber: order.orderNumber }).lean();
    const res = await admin.get(`/api/v1/admin/orders/${stored._id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.order.customer).toEqual({
      id: null,
      isGuest: true,
      name: 'Rahim Uddin',
      email: null,
      phone: '+880 1712-345678',
    });
  });
});

describe('guest payments (bKash, manual)', () => {
  beforeEach(async () => {
    const id = (await PaymentMethod.findOne({ code: 'bkash' }).lean())._id;
    const res = await admin.patch(`/api/v1/admin/payment-methods/${id}`, {
      accountNumber: '01700-000000',
      accountType: 'merchant',
      status: 'active',
    });
    expect(res.status).toBe(200);
  });

  it('submits and withdraws payment details with the order key only', async () => {
    const { order, guestKey } = await placed(body({ paymentMethod: 'bkash' }));
    const path = `/api/v1/orders/guest/${order.orderNumber}/payments`;
    const details = { transactionId: '8n7a6b5c9d', senderPhone: '+8801712345678' };

    expect((await post(path, details)).status).toBe(404);
    expect((await post(path, details, { 'X-Order-Key': 'C'.repeat(43) })).status).toBe(404);
    const res = await post(path, details, { 'X-Order-Key': guestKey });
    expect(res.status).toBe(201);
    const submission = res.body.data.submission;

    const stored = await PaymentSubmission.findById(submission.id).lean();
    expect(stored).toMatchObject({ user: null, customer: { name: 'Rahim Uddin', email: null } });
    expect(stored.statusHistory[0]).toMatchObject({ actorType: 'guest', actor: null });
    const view = await get(`/api/v1/orders/guest/${order.orderNumber}`, guestKey);
    expect(view.body.data.order.paymentStatus).toBe('submitted');

    // Staff see it in the payments queue as a guest's.
    const list = await admin.get('/api/v1/admin/payments');
    expect(list.body.data[0].customer).toMatchObject({ id: null, isGuest: true });

    const withdraw = await post(
      `${path}/${submission.id}/withdraw`,
      {},
      { 'X-Order-Key': guestKey },
    );
    expect(withdraw.status).toBe(200);
    expect(withdraw.body.data.submission.status).toBe('withdrawn');
    const entries = (await AuditLog.find({}).lean()).filter((e) =>
      ['payment.submitted', 'payment.withdrawn'].includes(e.action),
    );
    expect(entries).toHaveLength(2);
    expect(entries.every((e) => e.actorType === 'anonymous' && e.actor === null)).toBe(true);
  });

  it('a customer cannot reach a guest order’s payments through the customer routes', async () => {
    const { order } = await placed(body({ paymentMethod: 'bkash' }));
    const customer = await signedInCustomer(app);
    const res = await customer.post(`/api/v1/orders/${order.orderNumber}/payments`, {
      transactionId: '8n7a6b5c9d',
    });
    expect(res.status).toBe(404);
  });
});
