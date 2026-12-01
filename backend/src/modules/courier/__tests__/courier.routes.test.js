import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS } from '@shop/shared/constants/audit';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { SETTING_KEYS } from '@shop/shared/constants/settings';
import { setSteadfastFetchForTesting } from '../../../integrations/courier/steadfast.client.js';
import { AuditLog } from '../../audit/auditLog.model.js';
import { InventoryMovement } from '../../inventory/inventoryMovement.model.js';
import { newGuestKey } from '../../orders/guestAccess.js';
import { PaymentSubmission } from '../../payments/paymentSubmission.model.js';
import { Order } from '../../orders/order.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { Setting } from '../../settings/setting.model.js';
import { createFakeSteadfast } from '../../../../tests/helpers/fakeSteadfast.js';
import { signedInCustomer } from '../../../../tests/helpers/commerce.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';
import { createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';

// Steadfast courier against an in-memory fake Steadfast (tests/helpers/fakeSteadfast.js):
// sending (single, bulk), duplicate and uncertain-send safety, COD, webhook, refresh,
// customer tracking, settings, permissions and audit. No real request is ever made.

useTestDatabase();
const app = createTestApp();
const TOKEN = process.env.STEADFAST_WEBHOOK_TOKEN;
const SECRETS = [process.env.STEADFAST_API_KEY, process.env.STEADFAST_SECRET_KEY, TOKEN];

let fake;
let admin;
beforeEach(async () => {
  fake = createFakeSteadfast({
    apiKey: process.env.STEADFAST_API_KEY,
    secretKey: process.env.STEADFAST_SECRET_KEY,
  });
  setSteadfastFetchForTesting(fake.fetch);
  await seedSystemRoles();
  admin = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.ADMIN });
  await setEnabled(true);
});
afterAll(() =>
  setSteadfastFetchForTesting(async () => {
    throw new Error('Steadfast is not reachable from tests');
  }),
);

const setEnabled = (enabled) =>
  Setting.updateOne(
    { key: SETTING_KEYS.STEADFAST },
    { $set: { value: { enabled, lastCheck: null } } },
    { upsert: true },
  );

let counter = 0;
/** An order as checkout stores it (cash on delivery, Bangladesh), ready to dispatch. */
async function makeOrder(overrides = {}) {
  counter += 1;
  const now = new Date();
  const order = await Order.create({
    orderNumber: `ORD-261130-${String(counter).padStart(6, 'A')}`,
    user: null,
    customer: { name: 'Rahim Uddin', email: 'rahim@example.com', phone: '+880 1712-345678' },
    items: [
      {
        product: new mongoose.Types.ObjectId(),
        variantId: new mongoose.Types.ObjectId(),
        slug: 'tee',
        sku: 'TEE-1',
        name: 'Organic Tee',
        variantLabel: 'M',
        unitPrice: 147000,
        quantity: 2,
        lineTotal: 294000,
      },
    ],
    shippingAddress: {
      fullName: 'Rahim Uddin',
      phone: '+880 1712-345678',
      line1: 'House 1, Road 2',
      area: 'Dhanmondi',
      city: 'Dhaka',
      state: 'Dhaka',
      postalCode: '1205',
      country: 'BD',
    },
    deliveryInstructions: 'Call before delivery',
    shippingMethod: {
      methodId: new mongoose.Types.ObjectId(),
      code: 'standard',
      name: 'Standard',
      fee: 6000,
    },
    totals: { currency: 'BDT', subtotal: 294000, shippingTotal: 6000, grandTotal: 300000 },
    paymentMethod: 'cod',
    paymentDetails: { methodId: null, kind: 'cash_on_delivery', displayName: 'Cash on delivery' },
    status: 'processing',
    statusHistory: [{ from: null, to: 'pending', actorType: 'customer', at: now }],
    placedAt: now,
    idempotencyKey: randomUUID(),
    requestFingerprint: 'test',
    ...overrides,
  });
  return order.toObject();
}

const send = (order, as = admin) => as.post(`/api/v1/admin/orders/${order._id}/courier/send`);
const bulk = (ids, as = admin) =>
  as.post('/api/v1/admin/courier/steadfast/bulk', { orderIds: ids.map(String) });
const refresh = (order, as = admin) => as.post(`/api/v1/admin/orders/${order._id}/courier/refresh`);
const reconcile = (order) => admin.post(`/api/v1/admin/orders/${order._id}/courier/reconcile`);
const reload = (order) => Order.findById(order._id).lean();
const webhook = (body, token = TOKEN) => {
  const req = request(app).post('/api/v1/webhooks/steadfast');
  if (token !== null) req.set('Authorization', `Bearer ${token}`);
  return req.send(body);
};
const auditOf = (action) => AuditLog.find({ action }).lean();

describe('send one order to Steadfast', () => {
  it('creates the consignment with the documented fields and ships the order', async () => {
    const order = await makeOrder();
    const res = await send(order);
    expect(res.status).toBe(200);

    const [call] = fake.callsTo('POST', '/create_order');
    expect(call.headers['api-key']).toBe(process.env.STEADFAST_API_KEY);
    expect(call.body).toEqual({
      invoice: order.orderNumber,
      recipient_name: 'Rahim Uddin',
      recipient_phone: '01712345678',
      recipient_address: 'House 1, Road 2, Dhanmondi, Dhaka 1205',
      cod_amount: 3000,
      item_description: 'Organic Tee (M) x2',
      note: 'Call before delivery',
    });

    const courier = res.body.data.order.courier;
    expect(courier).toMatchObject({
      submissionStatus: 'submitted',
      consignmentId: '900001',
      trackingCode: 'TRK900001',
      codAmount: 300000,
      deliveryStatus: 'in_review',
      trackingUrl: null,
    });
    expect(res.body.data.order.status).toBe('shipped');
    const saved = await reload(order);
    expect(saved.shippedAt).toBeInstanceOf(Date);
    expect(saved.statusHistory.at(-1)).toMatchObject({
      from: 'processing',
      to: 'shipped',
      actorType: 'staff',
      note: 'Sent to Steadfast (consignment 900001)',
    });
    const [entry] = await auditOf(AUDIT_ACTIONS.COURIER_SUBMITTED);
    expect(entry.metadata).toMatchObject({
      orderNumber: order.orderNumber,
      consignmentId: '900001',
      codAmount: 300000,
    });
    expect(await auditOf(AUDIT_ACTIONS.ORDER_STATUS_CHANGED)).toHaveLength(1);
  });

  it('a confirmed order goes through processing to shipped (each step recorded)', async () => {
    const order = await makeOrder({ status: 'confirmed' });
    expect((await send(order)).status).toBe(200);
    const saved = await reload(order);
    expect(saved.statusHistory.slice(-2).map((h) => [h.from, h.to])).toEqual([
      ['confirmed', 'processing'],
      ['processing', 'shipped'],
    ]);
  });

  it('collects nothing for a paid order and the remaining amount otherwise (delivery charge once)', async () => {
    const paid = await makeOrder({ paymentStatus: 'paid' });
    await send(paid);
    expect(fake.callsTo('POST', '/create_order')[0].body.cod_amount).toBe(0);

    // Part of the total verified as paid (no partial payments exist today; never collected twice).
    const part = await makeOrder();
    await PaymentSubmission.collection.insertOne({
      order: part._id,
      orderNumber: part.orderNumber,
      status: 'verified',
      amount: 100000,
    });
    await send(part);
    expect(fake.callsTo('POST', '/create_order')[1].body.cod_amount).toBe(2000);
  });

  it('refuses orders that are not ready, and says why (nothing is sent)', async () => {
    const pending = await makeOrder({ status: 'pending' });
    const prepaid = await makeOrder({
      paymentMethod: 'bkash',
      paymentDetails: { methodId: null, kind: 'manual', displayName: 'bKash' },
    });
    const badPhone = await makeOrder();
    await Order.collection.updateOne(
      { _id: badPhone._id },
      { $set: { 'shippingAddress.phone': '12345', 'customer.phone': null } },
    );
    const noName = await makeOrder();
    await Order.collection.updateOne(
      { _id: noName._id },
      { $set: { 'shippingAddress.fullName': ' ' } },
    );
    const noAddress = await makeOrder();
    await Order.collection.updateOne(
      { _id: noAddress._id },
      { $set: { 'shippingAddress.line1': '' } },
    );

    for (const [order, path] of [
      [pending, 'order_status'],
      [prepaid, 'payment_unverified'],
      [badPhone, 'phone'],
      [noName, 'name'],
      [noAddress, 'address'],
    ]) {
      const res = await send(order);
      expect(res.status, path).toBe(409);
      expect(res.body.error.code).toBe('COURIER_NOT_ELIGIBLE');
      expect(res.body.error.details.map((d) => d.path)).toContain(path);
    }
    expect(fake.calls).toHaveLength(0);
  });

  it('never sends an order twice: a second click, or two at once, make one consignment', async () => {
    const order = await makeOrder();
    expect((await send(order)).status).toBe(200);
    const again = await send(order);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('COURIER_ALREADY_SUBMITTED');

    const other = await makeOrder();
    const results = await Promise.all([send(other), send(other), send(other)]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(fake.callsTo('POST', '/create_order')).toHaveLength(2);
  });

  it('needs the integration on and order:update', async () => {
    const order = await makeOrder();
    await setEnabled(false);
    expect((await send(order)).body.error.code).toBe('COURIER_DISABLED');
    await setEnabled(true);
    const support = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPPORT });
    expect((await send(order, support)).status).toBe(403);
    const customer = await signedInCustomer(app);
    expect((await send(order, customer)).status).toBe(403);
    expect((await request(app).post(`/api/v1/admin/orders/${order._id}/courier/send`)).status).toBe(
      401,
    );
    expect(fake.calls).toHaveLength(0);
  });

  it('a refusal frees the order to be fixed and sent again; it is audited', async () => {
    const order = await makeOrder();
    fake.next({ status: 422, body: { status: 422, errors: { recipient_address: ['Too short'] } } });
    const res = await send(order);
    expect(res.status).toBe(422);
    expect(res.body.error).toMatchObject({ code: 'COURIER_REJECTED' });
    expect(res.body.error.message).toMatch(/Too short/);
    const saved = await reload(order);
    expect(saved.courier.submissionStatus).toBe('failed');
    expect(saved.status).toBe('processing');
    const [failure] = await auditOf(AUDIT_ACTIONS.COURIER_SUBMISSION_FAILED);
    expect(failure).toMatchObject({ outcome: 'failure', metadata: { result: 'failed' } });

    expect((await send(order)).status).toBe(200);
  });

  it('wrong credentials: a clear message, never the keys', async () => {
    const order = await makeOrder();
    fake.next({ status: 401, body: { status: 401, message: 'Unauthorized' } });
    const res = await send(order);
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/refused the API credentials/);
    for (const secret of SECRETS) expect(JSON.stringify(res.body)).not.toContain(secret);
  });
});

describe('no clear answer: never resent blindly', () => {
  it('a timeout leaves it uncertain; "check" finds the parcel Steadfast did create', async () => {
    const order = await makeOrder();
    fake.next({ created: 'timeout' });
    const res = await send(order);
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('COURIER_UNAVAILABLE');
    expect((await reload(order)).courier.submissionStatus).toBe('uncertain');

    const again = await send(order);
    expect(again.body.error.code).toBe('COURIER_SUBMISSION_UNCERTAIN');
    expect(fake.callsTo('POST', '/create_order')).toHaveLength(1);

    const checked = await reconcile(order);
    expect(checked.status).toBe(200);
    expect(checked.body.data.order.courier).toMatchObject({
      submissionStatus: 'submitted',
      consignmentId: '900001',
      deliveryStatus: 'in_review',
    });
    expect(checked.body.data.order.status).toBe('shipped');
    expect(fake.callsTo('POST', '/create_order')).toHaveLength(1);
    const [entry] = await auditOf(AUDIT_ACTIONS.COURIER_RECONCILED);
    expect(entry.metadata).toMatchObject({ found: true, consignmentId: '900001' });
  });

  it('"check" with nothing at Steadfast allows sending again', async () => {
    const order = await makeOrder();
    fake.next('network');
    expect((await send(order)).status).toBe(502);
    const checked = await reconcile(order);
    expect(checked.body.data.order.courier.submissionStatus).toBe('failed');
    expect((await send(order)).status).toBe(200);
  });

  it('a server error, or "invoice already exists", is uncertain too', async () => {
    const a = await makeOrder();
    fake.next({ status: 500, body: { message: 'Server Error' } });
    expect((await send(a)).status).toBe(502);
    expect((await reload(a)).courier.submissionStatus).toBe('uncertain');

    const b = await makeOrder();
    fake.next({
      status: 422,
      body: { errors: { invoice: ['The invoice has already been taken.'] } },
    });
    expect((await send(b)).status).toBe(502);
    expect((await reload(b)).courier.submissionStatus).toBe('uncertain');
  });

  it('a send that never finished (stale "pending") counts as uncertain', async () => {
    const order = await makeOrder();
    await Order.collection.updateOne(
      { _id: order._id },
      {
        $set: {
          courier: {
            provider: 'steadfast',
            submissionStatus: 'pending',
            attemptId: 'a1',
            attemptedAt: new Date(Date.now() - 10 * 60 * 1000),
            statusHistory: [],
          },
        },
      },
    );
    expect((await send(order)).body.error.code).toBe('COURIER_SUBMISSION_UNCERTAIN');
    const view = await admin.get(`/api/v1/admin/orders/${order._id}`);
    expect(view.body.data.order.courier.submissionStatus).toBe('uncertain');
    expect(view.body.data.order.courierActions.canReconcile).toBe(true);
  });
});

describe('bulk send', () => {
  it('validates, skips and sends each order on its own, with one result per order', async () => {
    const ok1 = await makeOrder();
    const ok2 = await makeOrder({ status: 'confirmed', paymentStatus: 'paid' });
    const notReady = await makeOrder({ status: 'pending' });
    const done = await makeOrder();
    await send(done);
    const taken = await makeOrder();
    // Steadfast already has this invoice (sent outside the shop): uncertain, not resent.
    fake.consignmentOf(taken.orderNumber) ??
      (await fake.fetch('https://x/api/v1/create_order', {
        method: 'POST',
        headers: {
          'api-key': process.env.STEADFAST_API_KEY,
          'secret-key': process.env.STEADFAST_SECRET_KEY,
        },
        body: JSON.stringify({ invoice: taken.orderNumber, recipient_phone: '01712345678' }),
      }));
    const missing = new mongoose.Types.ObjectId();

    const res = await bulk([ok1._id, ok2._id, notReady._id, done._id, taken._id, missing]);
    expect(res.status).toBe(200);
    expect(res.body.data.summary).toEqual({
      requested: 6,
      submitted: 2,
      failed: 0,
      uncertain: 1,
      skipped: 3,
    });
    expect(res.body.data.results.map((r) => r.outcome)).toEqual([
      'submitted',
      'submitted',
      'skipped',
      'skipped',
      'uncertain',
      'skipped',
    ]);
    expect(res.body.data.results[2].reason).toMatch(/cannot be sent/);
    expect(res.body.data.results[3].reason).toMatch(/already with Steadfast/);

    const [call] = fake.callsTo('POST', '/create_order/bulk-order');
    expect(Array.isArray(call.body)).toBe(true);
    expect(call.body.map((o) => o.invoice)).toEqual([
      ok1.orderNumber,
      ok2.orderNumber,
      taken.orderNumber,
    ]);
    expect(call.body[1].cod_amount).toBe(0);
    expect((await reload(ok2)).status).toBe('shipped');
    const [summary] = await auditOf(AUDIT_ACTIONS.COURIER_BULK_SUBMITTED);
    expect(summary.metadata).toMatchObject({ submitted: 2, uncertain: 1, skipped: 3 });
  });

  it('a bulk timeout leaves every sent order uncertain; a missing answer too', async () => {
    const a = await makeOrder();
    const b = await makeOrder();
    fake.next('timeout');
    const res = await bulk([a._id, b._id]);
    expect(res.body.data.summary).toMatchObject({ submitted: 0, uncertain: 2 });

    const c = await makeOrder();
    fake.next({ status: 200, body: { status: 200, data: [] } });
    expect((await bulk([c._id])).body.data.results[0].outcome).toBe('uncertain');
  });

  it('a refused entry fails only that order', async () => {
    const a = await makeOrder();
    const b = await makeOrder();
    fake.next({
      status: 200,
      body: {
        status: 200,
        data: [
          { invoice: a.orderNumber, consignment_id: 777, tracking_code: 'T777', status: 'success' },
          {
            invoice: b.orderNumber,
            consignment_id: null,
            status: null,
            error: '["RECEIVER_PHONE_IS_REQUIRED"]',
          },
        ],
      },
    });
    const res = await bulk([a._id, b._id]);
    expect(res.body.data.results.map((r) => r.outcome)).toEqual(['submitted', 'failed']);
    expect(res.body.data.results[1].reason).toMatch(/RECEIVER_PHONE_IS_REQUIRED/);
    expect((await reload(b)).courier.submissionStatus).toBe('failed');
  });

  it('checks the request and the permission', async () => {
    const ids = Array.from({ length: 101 }, () => new mongoose.Types.ObjectId());
    expect((await bulk(ids)).status).toBe(400);
    const one = new mongoose.Types.ObjectId();
    expect((await bulk([one, one])).status).toBe(400);
    const support = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPPORT });
    expect((await bulk([one], support)).status).toBe(403);
  });
});

describe('status sync: webhook and refresh', () => {
  async function shipped() {
    const order = await makeOrder();
    await send(order);
    return reload(order);
  }

  it('the webhook needs the token and a valid body; unknown parcels are ignored', async () => {
    expect((await webhook({ consignment_id: 1 }, null)).status).toBe(401);
    expect(
      (await webhook({ consignment_id: 1 }, 'wrong-token-wrong-token-wrong-token-xx')).status,
    ).toBe(401);
    expect((await webhook({ status: 'delivered' })).status).toBe(400);
    expect((await webhook({ consignment_id: 'abc' })).status).toBe(400);
    const unknown = await webhook({ consignment_id: 424242, status: 'delivered' });
    expect(unknown.status).toBe(200);
    expect(unknown.body).toEqual({ status: 'success', message: 'Webhook received (ignored)' });
  });

  it('delivered (as Steadfast reports it) delivers a shipped order, once', async () => {
    const order = await shipped();
    fake.setStatus(order.courier.consignmentId, 'delivered');
    const res = await webhook({
      notification_type: 'delivery_status',
      consignment_id: Number(order.courier.consignmentId),
      invoice: order.orderNumber,
      status: 'delivered',
    });
    expect(res.status).toBe(200);
    const saved = await reload(order);
    expect(saved.status).toBe('delivered');
    expect(saved.deliveredAt).toBeInstanceOf(Date);
    expect(saved.courier.deliveryStatus).toBe('delivered');
    expect(saved.statusHistory.at(-1)).toMatchObject({ to: 'delivered', actorType: 'system' });

    // The same notification again (Steadfast retries): nothing changes twice.
    const again = await webhook({ consignment_id: Number(order.courier.consignmentId) });
    expect(again.body.message).toMatch(/duplicate|unchanged/);
    const updates = await auditOf(AUDIT_ACTIONS.COURIER_STATUS_UPDATED);
    expect(updates.filter((u) => u.metadata.after === 'delivered')).toHaveLength(1);
  });

  it('uses Steadfast’s status API, not the webhook body', async () => {
    const order = await shipped();
    fake.setStatus(order.courier.consignmentId, 'hold');
    await webhook({ consignment_id: order.courier.consignmentId, status: 'delivered' });
    const saved = await reload(order);
    expect(saved.courier.deliveryStatus).toBe('hold');
    expect(saved.status).toBe('shipped');
  });

  it('cancelled and partial delivery are recorded as such: no cancel, restock, refund or delivered', async () => {
    const order = await shipped();
    fake.setStatus(order.courier.consignmentId, 'partial_delivered');
    await webhook({ consignment_id: order.courier.consignmentId });
    let saved = await reload(order);
    expect(saved.status).toBe('shipped');
    expect(saved.courier.deliveryStatus).toBe('partial_delivered');

    await Order.updateOne({ _id: order._id }, { $set: { 'courier.lastWebhookAt': new Date(0) } });
    fake.setStatus(order.courier.consignmentId, 'cancelled');
    await webhook({ consignment_id: order.courier.consignmentId });
    saved = await reload(order);
    expect(saved.status).toBe('shipped');
    expect(saved.paymentStatus).toBe('unpaid');
    expect(saved.cancellation).toBeNull();
    expect(saved.courier.statusHistory.map((h) => h.status)).toEqual([
      'in_review',
      'partial_delivered',
      'cancelled',
    ]);
    expect(await InventoryMovement.countDocuments()).toBe(0);
    const view = await admin.get(`/api/v1/admin/orders/${order._id}`);
    expect(view.body.data.order.courier.needsAttention).toBe(true);
  });

  it('a failed status lookup answers 503 (Steadfast retries)', async () => {
    const order = await shipped();
    fake.next({ status: 500, body: {} });
    expect((await webhook({ consignment_id: order.courier.consignmentId })).status).toBe(503);
  });

  it('refresh reads the current status, at most once per 30 seconds, with order:update', async () => {
    const order = await shipped();
    await Order.updateOne({ _id: order._id }, { $set: { 'courier.lastSyncedAt': new Date(0) } });
    fake.setStatus(order.courier.consignmentId, 'pending');
    const res = await refresh(order);
    expect(res.status).toBe(200);
    expect(res.body.data.order.courier).toMatchObject({ deliveryStatus: 'pending' });
    expect(res.body.data.order.courier.history.at(-1)).toMatchObject({ source: 'refresh' });
    const soon = await refresh(order);
    expect(soon.status).toBe(429);
    expect(soon.body.error.code).toBe('COURIER_REFRESH_TOO_SOON');
    const support = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPPORT });
    expect((await refresh(order, support)).status).toBe(403);
    const [entry] = await auditOf(AUDIT_ACTIONS.COURIER_STATUS_UPDATED);
    expect(entry.metadata).toMatchObject({
      before: 'in_review',
      after: 'pending',
      source: 'refresh',
    });
  });

  it('refresh needs a sent order', async () => {
    const order = await makeOrder();
    expect((await refresh(order)).body.error.code).toBe('COURIER_NOT_SUBMITTED');
  });
});

describe('customer tracking', () => {
  it('shows the courier, tracking code and history to the order’s customer only', async () => {
    const customer = await signedInCustomer(app);
    const order = await makeOrder({ user: customer.userId });
    await send(order);
    const res = await customer.get(`/api/v1/orders/${order.orderNumber}`);
    expect(res.status).toBe(200);
    expect(res.body.data.order.courier).toEqual({
      name: 'Steadfast',
      trackingCode: 'TRK900001',
      trackingUrl: null,
      status: 'in_review',
      statusAt: expect.any(String),
      history: [{ status: 'in_review', at: expect.any(String) }],
    });
    const body = JSON.stringify(res.body);
    expect(body).not.toMatch(/consignmentId|codAmount|lastError|attempt/);
    const other = await signedInCustomer(app);
    expect((await other.get(`/api/v1/orders/${order.orderNumber}`)).status).toBe(404);
  });

  it('a guest sees it with the order key; the status-only lookup never shows it', async () => {
    const access = newGuestKey();
    const order = await makeOrder({ guestKeyHashes: [access.hash] });
    await send(order);
    const res = await request(app)
      .get(`/api/v1/orders/guest/${order.orderNumber}`)
      .set('X-Order-Key', access.key);
    expect(res.body.data.order.courier.trackingCode).toBe('TRK900001');
    expect((await request(app).get(`/api/v1/orders/guest/${order.orderNumber}`)).status).toBe(404);
  });

  it('orders never sent have no courier information (old orders keep working)', async () => {
    const order = await makeOrder();
    const res = await admin.get(`/api/v1/admin/orders/${order._id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.order.courier).toBeNull();
    expect(res.body.data.order.courierActions).toMatchObject({
      enabled: true,
      configured: true,
      canSend: true,
      codAmount: 300000,
      problems: [],
    });
    const list = await admin.get('/api/v1/admin/orders');
    expect(list.body.data[0].courier).toBeNull();
  });
});

describe('integration settings', () => {
  it('shows the state without any secret; staff with settings:read only', async () => {
    const res = await admin.get('/api/v1/admin/courier/steadfast');
    expect(res.status).toBe(200);
    expect(res.body.data.steadfast).toMatchObject({
      enabled: true,
      configured: true,
      webhookConfigured: true,
      trackingLinks: false,
      baseUrl: 'https://portal.packzy.com/api/v1',
      webhookPath: '/api/v1/webhooks/steadfast',
    });
    for (const secret of SECRETS) expect(JSON.stringify(res.body)).not.toContain(secret);
    const support = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPPORT });
    expect((await support.get('/api/v1/admin/courier/steadfast')).status).toBe(403);
  });

  it('verifies the connection (balance), keeps the result and audits it', async () => {
    const res = await admin.post('/api/v1/admin/courier/steadfast/verify');
    expect(res.body.data.steadfast).toMatchObject({
      balance: 1500,
      lastCheck: { ok: true, message: 'Connected to Steadfast.' },
    });
    fake.next({ status: 401, body: { message: 'Unauthorized' } });
    const bad = await admin.post('/api/v1/admin/courier/steadfast/verify');
    expect(bad.body.data.steadfast.lastCheck).toMatchObject({
      ok: false,
      message: expect.stringMatching(/refused the API key/),
    });
    const entries = await auditOf(AUDIT_ACTIONS.COURIER_CONNECTION_VERIFIED);
    expect(entries.map((e) => e.outcome).sort()).toEqual(['failure', 'success']);
  });

  it('turning it on/off is a settings change (audited); nothing else is accepted', async () => {
    await Setting.deleteMany({ key: SETTING_KEYS.STEADFAST });
    const res = await admin.patch('/api/v1/admin/settings', { steadfast: { enabled: true } });
    expect(res.status).toBe(200);
    expect(res.body.data.settings.steadfast).toMatchObject({ enabled: true });
    expect(
      (await admin.patch('/api/v1/admin/settings', { steadfast: { apiKey: 'x' } })).status,
    ).toBe(400);
    expect(
      (await admin.patch('/api/v1/admin/settings', { steadfast: { lastCheck: null } })).status,
    ).toBe(400);
    const entries = await AuditLog.find({ 'metadata.key': 'steadfast' }).lean();
    expect(entries).toHaveLength(1);
  });

  it('fraud check: Steadfast’s phone history, read-only', async () => {
    const order = await makeOrder();
    const res = await admin.get(`/api/v1/admin/orders/${order._id}/courier/fraud-check`);
    expect(res.body.data.fraudCheck).toMatchObject({
      phone: '01712345678',
      source: 'Steadfast',
      totalParcels: 5,
      delivered: 4,
      cancelled: 1,
      reports: 0,
    });
    expect(fake.callsTo('GET', '/fraud_check/01712345678')).toHaveLength(1);
  });

  it('no audit entry ever holds a credential or the webhook token', async () => {
    const order = await makeOrder();
    await send(order);
    await admin.post('/api/v1/admin/courier/steadfast/verify');
    const all = JSON.stringify(await AuditLog.find().lean());
    for (const secret of SECRETS) expect(all).not.toContain(secret);
  });
});
