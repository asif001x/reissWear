import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUDIT_ACTIONS } from '@shop/shared/constants/audit';
import { SETTING_KEYS } from '@shop/shared/constants/settings';
import { createLogger, logger } from '../../../config/logger.js';
import { setSteadfastFetchForTesting } from '../../../integrations/courier/steadfast.client.js';
import { AuditLog } from '../../audit/auditLog.model.js';
import { InventoryMovement } from '../../inventory/inventoryMovement.model.js';
import { Order } from '../../orders/order.model.js';
import { Setting } from '../../settings/setting.model.js';
import { createFakeSteadfast } from '../../../../tests/helpers/fakeSteadfast.js';
import { createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';

// POST /api/v1/webhooks/steadfast against the fake Steadfast (tests/helpers/fakeSteadfast.js):
// authentication, payload validation, the body never being trusted for the status, replays
// and duplicates, every courier outcome, provider failures, order safety, audit and logs.
// Placeholder credentials only (tests/setup.js); no request leaves the test process.

useTestDatabase();

// Everything the API logs in this file: the HTTP log lines and the service logger's calls.
const logged = [];
const app = createTestApp({
  logger: createLogger({ level: 'trace', destination: { write: (line) => logged.push(line) } }),
});
const TOKEN = process.env.STEADFAST_WEBHOOK_TOKEN;
const SECRETS = [process.env.STEADFAST_API_KEY, process.env.STEADFAST_SECRET_KEY, TOKEN];
const CID = '900001';

let fake;
beforeEach(() => {
  fake = createFakeSteadfast({
    apiKey: process.env.STEADFAST_API_KEY,
    secretKey: process.env.STEADFAST_SECRET_KEY,
  });
  setSteadfastFetchForTesting(fake.fetch);
  for (const level of ['trace', 'debug', 'info', 'warn', 'error', 'fatal']) {
    vi.spyOn(logger, level).mockImplementation((...args) => {
      logged.push(JSON.stringify(args));
    });
  }
});
afterEach(() => vi.restoreAllMocks());
afterAll(() =>
  setSteadfastFetchForTesting(async () => {
    throw new Error('Steadfast is not reachable from tests');
  }),
);

let counter = 0;
/** An order already with Steadfast (consignment `CID`), shipped, cash on delivery, unpaid. */
async function sentOrder({ consignmentId = CID, ...overrides } = {}) {
  counter += 1;
  const at = new Date(Date.now() - 60 * 60 * 1000);
  const order = await Order.create({
    orderNumber: `ORD-261130-W${String(counter).padStart(5, 'A')}`,
    user: null,
    customer: { name: 'Rahim Uddin', email: null, phone: '01712345678' },
    items: [
      {
        product: new mongoose.Types.ObjectId(),
        variantId: new mongoose.Types.ObjectId(),
        slug: 'tee',
        sku: 'TEE-1',
        name: 'Tee',
        unitPrice: 147000,
        quantity: 2,
        lineTotal: 294000,
      },
    ],
    shippingAddress: {
      fullName: 'Rahim Uddin',
      phone: '01712345678',
      line1: 'House 1',
      city: 'Dhaka',
      state: 'Dhaka',
      country: 'BD',
    },
    shippingMethod: {
      methodId: new mongoose.Types.ObjectId(),
      code: 'standard',
      name: 'Standard',
      fee: 6000,
    },
    totals: { currency: 'BDT', subtotal: 294000, shippingTotal: 6000, grandTotal: 300000 },
    paymentMethod: 'cod',
    paymentDetails: { methodId: null, kind: 'cash_on_delivery', displayName: 'Cash on delivery' },
    status: 'shipped',
    shippedAt: at,
    statusHistory: [
      { from: null, to: 'pending', actorType: 'customer', at },
      { from: 'processing', to: 'shipped', actorType: 'staff', at },
    ],
    courier: {
      provider: 'steadfast',
      submissionStatus: 'submitted',
      attemptId: randomUUID(),
      attemptedAt: at,
      codAmount: 300000,
      consignmentId,
      trackingCode: `TRK${consignmentId}`,
      submittedAt: at,
      deliveryStatus: 'in_review',
      deliveryStatusAt: at,
      lastSyncedAt: at,
      statusHistory: [{ status: 'in_review', source: 'submission', at }],
    },
    placedAt: at,
    idempotencyKey: randomUUID(),
    requestFingerprint: 'test',
    ...overrides,
  });
  if (consignmentId) fake.setStatus(consignmentId, 'in_review');
  return order.toObject();
}

const post = (body, { authorization = `Bearer ${TOKEN}`, type } = {}) => {
  const req = request(app).post('/api/v1/webhooks/steadfast');
  if (authorization !== null) req.set('Authorization', authorization);
  if (type) req.set('Content-Type', type);
  return req.send(body);
};
const notify = (consignmentId = CID, extra = {}) =>
  post({
    notification_type: 'delivery_status',
    consignment_id: Number(consignmentId),
    ...extra,
  });
const reload = (order) => Order.findById(order._id).lean();
const lookups = () => fake.callsTo('GET', '/status_by_cid/');
const audits = (action = AUDIT_ACTIONS.COURIER_STATUS_UPDATED) => AuditLog.find({ action }).lean();

/** Nothing the courier must never touch has moved. */
async function expectUntouched(order) {
  const saved = await reload(order);
  expect(saved.paymentStatus).toBe('unpaid');
  expect(saved.payment?.paidAt ?? null).toBeNull();
  expect(saved.cancellation).toBeNull();
  expect(saved.inventoryRestoredAt).toBeNull();
  expect(await InventoryMovement.countDocuments()).toBe(0);
  return saved;
}

describe('webhook authentication', () => {
  it('accepts the configured token (the Bearer scheme in any case)', async () => {
    await sentOrder();
    expect((await post({ consignment_id: CID })).status).toBe(200);
    expect((await post({ consignment_id: CID }, { authorization: `bearer ${TOKEN}` })).status).toBe(
      200,
    );
  });

  it('rejects a wrong, missing or malformed token before doing anything', async () => {
    const order = await sentOrder();
    fake.setStatus(CID, 'delivered');
    for (const authorization of [
      null,
      '',
      'Bearer',
      `Basic ${TOKEN}`,
      `Bearer ${TOKEN}x`,
      `Bearer ${TOKEN.slice(0, -1)}`,
      `Bearer ${'x'.repeat(TOKEN.length)}`,
      `Bearer ${TOKEN} extra`,
      TOKEN,
    ]) {
      const res = await post({ consignment_id: CID, status: 'delivered' }, { authorization });
      expect(res.status, String(authorization)).toBe(401);
      expect(res.body.error.code).toBe('WEBHOOK_UNAUTHORIZED');
    }
    expect(lookups()).toHaveLength(0);
    expect((await reload(order)).status).toBe('shipped');
    expect(await audits()).toHaveLength(0);
  });

  it('checks the token before reading the body', async () => {
    const res = await post('{not json', {
      authorization: 'Bearer nope',
      type: 'application/json',
    });
    expect(res.status).toBe(401);
  });

  it('is not behind the browser Origin check and needs no cookie', async () => {
    await sentOrder();
    const res = await request(app)
      .post('/api/v1/webhooks/steadfast')
      .set('Authorization', `Bearer ${TOKEN}`)
      .set('Origin', 'https://evil.example')
      .send({ consignment_id: CID });
    expect(res.status).toBe(200);
  });
});

describe('webhook payload', () => {
  it('refuses malformed bodies (400) without looking anything up', async () => {
    await sentOrder();
    const bad = [
      {},
      { status: 'delivered' },
      { consignment_id: null },
      { consignment_id: 'abc' },
      { consignment_id: '12;DROP' },
      { consignment_id: -5 },
      { consignment_id: 1.5 },
      { consignment_id: { $gt: '' } },
      { consignment_id: [CID] },
      [{ consignment_id: CID }],
    ];
    for (const body of bad) {
      const res = await post(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    const notJson = await post('{"consignment_id":', { type: 'application/json' });
    expect(notJson.status).toBe(400);
    expect(notJson.body.error.code).toBe('INVALID_JSON');
    const tooBig = await post({ consignment_id: CID, padding: 'x'.repeat(20 * 1024) });
    expect(tooBig.status).toBe(413);
    expect(lookups()).toHaveLength(0);
  });

  it('ignores an unknown consignment (200, nothing looked up or changed)', async () => {
    const order = await sentOrder();
    const res = await notify('424242', { invoice: order.orderNumber, status: 'delivered' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'success', message: 'Webhook received (ignored)' });
    expect(lookups()).toHaveLength(0);
    expect((await reload(order)).courier.deliveryStatus).toBe('in_review');
  });

  it('uses only consignment_id: the status comes from Steadfast’s status endpoint', async () => {
    const order = await sentOrder();
    const other = await sentOrder({ consignmentId: '900002' });
    fake.setStatus(CID, 'hold');
    // The body claims "delivered" and names another order's invoice: both are ignored.
    const res = await notify(CID, {
      status: 'delivered',
      invoice: other.orderNumber,
      cod_amount: 0,
    });
    expect(res.body.message).toBe('Webhook received (updated)');
    expect(lookups().map((c) => c.path)).toEqual([`/status_by_cid/${CID}`]);
    expect(lookups()[0].headers['api-key']).toBe(process.env.STEADFAST_API_KEY);
    const saved = await reload(order);
    expect(saved.status).toBe('shipped');
    expect(saved.courier.deliveryStatus).toBe('hold');
    expect((await reload(other)).courier.deliveryStatus).toBe('in_review');
  });

  it('a fake "delivered" webhook cannot deliver an order Steadfast has not delivered', async () => {
    const order = await sentOrder();
    const res = await notify(CID, { status: 'delivered', delivery_status: 'delivered' });
    expect(res.body.message).toBe('Webhook received (unchanged)');
    const saved = await expectUntouched(order);
    expect(saved.status).toBe('shipped');
    expect(saved.deliveredAt).toBeNull();
    expect(await audits()).toHaveLength(0);
  });
});

describe('courier outcomes (as reported by the status endpoint)', () => {
  it('in review: nothing changes', async () => {
    const order = await sentOrder();
    expect((await notify()).body.message).toBe('Webhook received (unchanged)');
    const saved = await expectUntouched(order);
    expect(saved.courier.statusHistory).toHaveLength(1);
    expect(saved.courier.lastWebhookAt).toBeInstanceOf(Date);
  });

  it('hold: recorded, order still shipped', async () => {
    const order = await sentOrder();
    fake.setStatus(CID, 'hold');
    await notify();
    const saved = await expectUntouched(order);
    expect(saved.status).toBe('shipped');
    expect(saved.courier.deliveryStatus).toBe('hold');
  });

  it('delivered: Shipped → Delivered by the system, once', async () => {
    const order = await sentOrder();
    fake.setStatus(CID, 'delivered');
    expect((await notify()).body.message).toBe('Webhook received (updated)');
    const saved = await reload(order);
    expect(saved.status).toBe('delivered');
    expect(saved.deliveredAt).toBeInstanceOf(Date);
    expect(saved.statusHistory.at(-1)).toMatchObject({
      from: 'shipped',
      to: 'delivered',
      actorType: 'system',
      actor: null,
      note: 'Delivered (reported by Steadfast)',
    });
    // Payment is never changed by the courier (cash is recorded by staff).
    expect(saved.paymentStatus).toBe('unpaid');
    expect(await InventoryMovement.countDocuments()).toBe(0);
  });

  it('cancelled: recorded distinctly; no order cancellation, restock, refund or payment change', async () => {
    const order = await sentOrder();
    fake.setStatus(CID, 'cancelled');
    await notify();
    const saved = await expectUntouched(order);
    expect(saved.status).toBe('shipped');
    expect(saved.courier.deliveryStatus).toBe('cancelled');
  });

  it('partial delivered: never treated as delivered', async () => {
    const order = await sentOrder();
    fake.setStatus(CID, 'partial_delivered');
    await notify();
    const saved = await expectUntouched(order);
    expect(saved.status).toBe('shipped');
    expect(saved.deliveredAt).toBeNull();
    expect(saved.courier.deliveryStatus).toBe('partial_delivered');
  });

  it('an unknown status is kept as reported and changes nothing else', async () => {
    const order = await sentOrder();
    fake.setStatus(CID, 'lost_in_transit');
    await notify();
    const saved = await expectUntouched(order);
    expect(saved.status).toBe('shipped');
    expect(saved.courier.deliveryStatus).toBe('lost_in_transit');
  });

  it('a status in an unusable format is refused (503) and changes nothing', async () => {
    const order = await sentOrder();
    fake.setStatus(CID, 'DELIVERED <script>');
    const res = await notify();
    expect(res.status).toBe(503);
    const saved = await expectUntouched(order);
    expect(saved.courier.deliveryStatus).toBe('in_review');
    expect(saved.courier.webhookLockedAt).toBeNull();
  });

  it('the courier cannot bypass the order rules: delivered on a cancelled or unshipped order', async () => {
    const cancelled = await sentOrder({ status: 'cancelled' });
    fake.setStatus(CID, 'delivered');
    await notify();
    let saved = await reload(cancelled);
    expect(saved.status).toBe('cancelled');
    expect(saved.courier.deliveryStatus).toBe('delivered');

    const processing = await sentOrder({ consignmentId: '900003', status: 'processing' });
    fake.setStatus('900003', 'delivered');
    await notify('900003');
    saved = await reload(processing);
    expect(saved.status).toBe('processing');
    expect(saved.deliveredAt).toBeNull();
    expect(await audits(AUDIT_ACTIONS.ORDER_STATUS_CHANGED)).toHaveLength(0);
  });
});

describe('provider failures', () => {
  it('a status API error answers 503 and the retry is processed (not taken for a duplicate)', async () => {
    const order = await sentOrder();
    fake.setStatus(CID, 'delivered');
    fake.next({ status: 500, body: { message: 'Server Error' } });
    const res = await notify();
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('COURIER_UNAVAILABLE');
    expect((await reload(order)).status).toBe('shipped');

    // Steadfast retries at once: the lock was released, so the update is not lost.
    expect((await notify()).body.message).toBe('Webhook received (updated)');
    expect((await reload(order)).status).toBe('delivered');
  });

  it('a timeout, a network error or an unknown parcel at Steadfast answer 503 too', async () => {
    const order = await sentOrder();
    for (const failure of ['timeout', 'network', { status: 404, body: { message: 'Not found' } }]) {
      fake.next(failure);
      expect((await notify()).status).toBe(503);
    }
    const saved = await expectUntouched(order);
    expect(saved.courier.deliveryStatus).toBe('in_review');
    expect(saved.courier.webhookLockedAt).toBeNull();
    expect(await audits()).toHaveLength(0);
  });

  it('a lock left by a crash is taken over after 30 seconds', async () => {
    const order = await sentOrder();
    await Order.updateOne(
      { _id: order._id },
      { $set: { 'courier.webhookLockedAt': new Date(Date.now() - 5000) } },
    );
    expect((await notify()).body.message).toBe('Webhook received (duplicate)');
    await Order.updateOne(
      { _id: order._id },
      { $set: { 'courier.webhookLockedAt': new Date(Date.now() - 31 * 1000) } },
    );
    fake.setStatus(CID, 'hold');
    expect((await notify()).body.message).toBe('Webhook received (updated)');
  });
});

describe('replays and duplicates', () => {
  it('the same delivered webhook again and again: one change, one audit, one transition', async () => {
    const order = await sentOrder();
    fake.setStatus(CID, 'delivered');
    const messages = [];
    for (let i = 0; i < 4; i += 1) messages.push((await notify()).body.message);
    expect(messages[0]).toBe('Webhook received (updated)');
    expect(messages.slice(1)).toEqual([
      'Webhook received (unchanged)',
      'Webhook received (unchanged)',
      'Webhook received (unchanged)',
    ]);
    const saved = await reload(order);
    expect(saved.statusHistory.filter((h) => h.to === 'delivered')).toHaveLength(1);
    expect(saved.courier.statusHistory.filter((h) => h.status === 'delivered')).toHaveLength(1);
    expect(await audits()).toHaveLength(1);
    expect(await audits(AUDIT_ACTIONS.ORDER_STATUS_CHANGED)).toHaveLength(1);
  });

  it('concurrent duplicates: one lookup does the work, the rest are acknowledged', async () => {
    const order = await sentOrder();
    fake.setStatus(CID, 'delivered');
    const results = await Promise.all(Array.from({ length: 6 }, () => notify()));
    expect(results.every((r) => r.status === 200)).toBe(true);
    const messages = results.map((r) => r.body.message);
    expect(messages.filter((m) => m === 'Webhook received (updated)')).toHaveLength(1);
    expect(lookups().length).toBeLessThan(6);
    const saved = await reload(order);
    expect(saved.status).toBe('delivered');
    expect(saved.statusHistory.filter((h) => h.to === 'delivered')).toHaveLength(1);
    expect(await audits()).toHaveLength(1);
    expect(saved.courier.webhookLockedAt).toBeNull();
  });

  it('a later, different status is still applied (repeats never block real updates)', async () => {
    const order = await sentOrder();
    fake.setStatus(CID, 'hold');
    await notify();
    fake.setStatus(CID, 'delivered');
    await notify();
    const saved = await reload(order);
    expect(saved.courier.statusHistory.map((h) => h.status)).toEqual([
      'in_review',
      'hold',
      'delivered',
    ]);
    expect(saved.status).toBe('delivered');
  });

  it('keeps syncing parcels already sent when the integration is switched off', async () => {
    await Setting.updateOne(
      { key: SETTING_KEYS.STEADFAST },
      { $set: { value: { enabled: false, lastCheck: null } } },
      { upsert: true },
    );
    const order = await sentOrder();
    fake.setStatus(CID, 'hold');
    await notify();
    expect((await reload(order)).courier.deliveryStatus).toBe('hold');
  });
});

describe('audit and logs', () => {
  it('audits each real change as the system, with the request context and safe metadata', async () => {
    const order = await sentOrder();
    fake.setStatus(CID, 'delivered');
    await request(app)
      .post('/api/v1/webhooks/steadfast')
      .set('Authorization', `Bearer ${TOKEN}`)
      .set('User-Agent', 'Steadfast-Webhook/1.0')
      .send({ consignment_id: CID });
    const [entry] = await audits();
    expect(entry).toMatchObject({
      actorType: 'system',
      actor: null,
      targetType: 'order',
      userAgent: 'Steadfast-Webhook/1.0',
      metadata: {
        orderNumber: order.orderNumber,
        consignmentId: CID,
        before: 'in_review',
        after: 'delivered',
        source: 'webhook',
        orderDelivered: true,
      },
    });
    expect(entry.targetId.toString()).toBe(order._id.toString());
    const [transition] = await audits(AUDIT_ACTIONS.ORDER_STATUS_CHANGED);
    expect(transition).toMatchObject({
      actorType: 'system',
      metadata: { after: { status: 'delivered' } },
    });
  });

  it('never writes the webhook token or API keys to logs, audit entries or responses', async () => {
    logged.length = 0;
    const order = await sentOrder();
    const responses = [];
    responses.push(await notify());
    responses.push(await post({ consignment_id: CID }, { authorization: 'Bearer wrong' }));
    responses.push(await post({ consignment_id: CID }, { authorization: `Bearer ${TOKEN}x` }));
    responses.push(await post({}));
    responses.push(await notify('424242'));
    fake.next({ status: 401, body: { message: 'Unauthorized' } });
    responses.push(await notify());
    fake.next('timeout');
    responses.push(await notify());
    fake.setStatus(CID, 'delivered');
    responses.push(await notify());
    expect((await reload(order)).status).toBe('delivered');

    expect(logged.length).toBeGreaterThan(0);
    const everything = [
      logged.join('\n'),
      JSON.stringify(await AuditLog.find().lean()),
      JSON.stringify(responses.map((r) => r.body)),
      JSON.stringify(await Order.find().lean()),
    ].join('\n');
    for (const secret of SECRETS) expect(everything).not.toContain(secret);
    expect(logged.join('\n')).not.toMatch(/authorization|bearer/i);
  });
});
