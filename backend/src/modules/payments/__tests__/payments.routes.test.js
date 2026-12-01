import { randomUUID } from 'node:crypto';
import request from 'supertest';
import sharp from 'sharp';
import { beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { AuditLog } from '../../audit/auditLog.model.js';
import { Order } from '../../orders/order.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { PaymentMethod } from '../paymentMethod.model.js';
import { PaymentSubmission } from '../paymentSubmission.model.js';
import { seedPaymentMethods } from '../paymentMethods.service.js';
import { fakeS3 } from '../../../../tests/helpers/fakeS3.js';
import { createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';
import {
  newAddress,
  sellableProduct,
  shippingMethod,
  signedInCustomer,
  stockOf,
} from '../../../../tests/helpers/commerce.js';

// Manual payments (Phase 8) against the in-memory replica set. Nothing here contacts bKash,
// Nagad or SSLCommerz: there is nothing to contact.

useTestDatabase();
const app = createTestApp();

const BKASH_NUMBER = '01700-000000';
let customer;
let other;
let admin;
let orderManager;
let support;
let catalog;
let product;

const png = (w = 40, h = 60) =>
  sharp({ create: { width: w, height: h, channels: 3, background: '#3366aa' } })
    .png()
    .toBuffer();

beforeEach(async () => {
  await seedSystemRoles();
  await seedPaymentMethods();
  customer = await signedInCustomer(app);
  other = await signedInCustomer(app);
  admin = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.ADMIN });
  orderManager = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.ORDER_MANAGER });
  support = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPPORT });
  catalog = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.CATALOG_MANAGER });
  product = await sellableProduct({ variants: [{ sku: 'TEE-1', price: 2500, stock: 10 }] });
  await shippingMethod();
});

const methodId = async (code) => (await PaymentMethod.findOne({ code }).lean())._id.toString();

async function activateBkash(extra = {}) {
  const res = await admin.patch(`/api/v1/admin/payment-methods/${await methodId('bkash')}`, {
    accountNumber: BKASH_NUMBER,
    accountType: 'merchant',
    status: 'active',
    ...extra,
  });
  expect(res.status).toBe(200);
  return res.body.data.method;
}

/** Places a 2 × 2500 + 500 shipping = 5500 order with `paymentMethod`. */
async function placeOrder(as = customer, paymentMethod = 'bkash') {
  expect(
    (await as.post('/api/v1/cart/items', { slug: product.slug, sku: 'TEE-1', quantity: 2 })).status,
  ).toBe(200);
  const res = await as
    .post('/api/v1/orders', {
      address: newAddress(),
      shippingMethod: 'standard',
      expectedTotal: 5500,
      paymentMethod,
    })
    .set('Idempotency-Key', randomUUID());
  expect(res.status).toBe(201);
  return res.body.data.order;
}

const submit = (orderNumber, body, as = customer) =>
  as.post(`/api/v1/orders/${orderNumber}/payments`, body);

const submitWithFile = (orderNumber, buffer, fields, as = customer) =>
  as.upload(`/api/v1/orders/${orderNumber}/payments`, buffer, { fields, filename: 'pay.png' });

const VALID = { transactionId: '8n7a6b5c9d', senderPhone: '+8801712345678' };

async function submitted(orderNumber, body = VALID) {
  const res = await submit(orderNumber, body);
  expect(res.status).toBe(201);
  return res.body.data.submission;
}

// ---------------------------------------------------------------------------------------------

describe('payment methods (admin)', () => {
  it('seeds COD, bKash and Nagad enabled and SSLCommerz as a disabled gateway', async () => {
    const res = await admin.get('/api/v1/admin/payment-methods');
    expect(res.status).toBe(200);
    const byCode = Object.fromEntries(res.body.data.methods.map((m) => [m.code, m]));
    expect(Object.keys(byCode)).toEqual(['cod', 'bkash', 'nagad', 'sslcommerz']);
    expect(byCode.cod).toMatchObject({
      status: 'active',
      builtIn: true,
      checkout: { offered: true, reason: null },
    });
    // Enabled, manual Send Money, no hard-coded number: offered once an admin enters one.
    for (const code of ['bkash', 'nagad']) {
      expect(byCode[code]).toMatchObject({
        status: 'active',
        kind: 'manual',
        accountNumber: '',
        requireTransactionId: true,
        requireSenderPhone: true,
        checkout: { offered: false, reason: 'missing_account' },
      });
    }
    expect(byCode.sslcommerz).toMatchObject({
      status: 'inactive',
      kind: 'gateway',
      provider: 'sslcommerz',
      integrated: false,
      accountNumber: '',
      checkout: { offered: false, reason: 'gateway_not_integrated' },
    });
    // Idempotent: a second seed changes nothing.
    await activateBkash();
    expect(await seedPaymentMethods()).toEqual([]);
    expect((await PaymentMethod.findOne({ code: 'bkash' })).accountNumber).toBe(BKASH_NUMBER);
  });

  it('enforces permissions: catalog 403, support 403, order manager read-only', async () => {
    expect((await catalog.get('/api/v1/admin/payment-methods')).status).toBe(403);
    expect((await support.get('/api/v1/admin/payment-methods')).status).toBe(403);
    expect((await customer.get('/api/v1/admin/payment-methods')).status).toBe(403);
    expect((await request(app).get('/api/v1/admin/payment-methods')).status).toBe(401);
    expect((await orderManager.get('/api/v1/admin/payment-methods')).status).toBe(200);
    const id = await methodId('bkash');
    expect(
      (await orderManager.patch(`/api/v1/admin/payment-methods/${id}`, { status: 'active' }))
        .status,
    ).toBe(403);
    expect(
      (
        await orderManager.post('/api/v1/admin/payment-methods', {
          code: 'x-pay',
          displayName: 'X',
        })
      ).status,
    ).toBe(403);
    expect((await orderManager.delete(`/api/v1/admin/payment-methods/${id}`)).status).toBe(403);
  });

  it('creates, validates, reorders and deletes methods, with audit entries', async () => {
    const created = await admin.post('/api/v1/admin/payment-methods', {
      code: 'Rocket',
      displayName: 'Rocket',
      instructions: 'Send money with Rocket.',
    });
    expect(created.status).toBe(201);
    expect(created.body.data.method).toMatchObject({
      code: 'rocket',
      status: 'inactive',
      kind: 'manual',
    });

    // Reserved and duplicate codes.
    expect(
      (await admin.post('/api/v1/admin/payment-methods', { code: 'cod', displayName: 'Cash' })).body
        .error.code,
    ).toBe('PAYMENT_METHOD_CODE_TAKEN');
    expect(
      (await admin.post('/api/v1/admin/payment-methods', { code: 'rocket', displayName: 'Again' }))
        .status,
    ).toBe(409);
    // May be enabled without an account number, but is not offered until it has one.
    const id = created.body.data.method.id;
    const noAccount = await admin.patch(`/api/v1/admin/payment-methods/${id}`, {
      status: 'active',
    });
    expect(noAccount.status).toBe(200);
    expect(noAccount.body.data.method.checkout).toEqual({
      offered: false,
      reason: 'missing_account',
    });
    // Staff must be able to identify a payment.
    const blind = await admin.patch(`/api/v1/admin/payment-methods/${id}`, {
      requireTransactionId: false,
      screenshotPolicy: 'optional',
    });
    expect(blind.status).toBe(422);
    // COD has no account or submission settings.
    const cod = await admin.patch(`/api/v1/admin/payment-methods/${await methodId('cod')}`, {
      accountNumber: '123',
    });
    expect(cod.status).toBe(400);
    expect(
      (await admin.delete(`/api/v1/admin/payment-methods/${await methodId('cod')}`)).status,
    ).toBe(409);

    // Reorder: every method exactly once.
    const all = (await admin.get('/api/v1/admin/payment-methods')).body.data.methods;
    const reversed = all.map((m) => m.id).reverse();
    expect(
      (await admin.patch('/api/v1/admin/payment-methods/order', { methodIds: reversed.slice(1) }))
        .status,
    ).toBe(400);
    const reordered = await admin.patch('/api/v1/admin/payment-methods/order', {
      methodIds: reversed,
    });
    expect(reordered.status).toBe(200);
    expect(reordered.body.data.methods.map((m) => m.id)).toEqual(reversed);

    // Unused → deletable.
    expect((await admin.delete(`/api/v1/admin/payment-methods/${id}`)).status).toBe(204);
    const actions = (await AuditLog.distinct('action')).filter((a) => a.startsWith('payment.'));
    expect(actions).toEqual(
      expect.arrayContaining([
        'payment.method_created',
        'payment.methods_reordered',
        'payment.method_deleted',
      ]),
    );
  });

  it('records activation separately and never deletes a used method', async () => {
    const id = await methodId('bkash');
    expect(
      (await admin.patch(`/api/v1/admin/payment-methods/${id}`, { status: 'inactive' })).status,
    ).toBe(200);
    await activateBkash();
    const audits = await AuditLog.find({ action: 'payment.method_status_changed' })
      .sort({ createdAt: 1, _id: 1 })
      .lean();
    expect(audits.map((a) => [a.metadata.before, a.metadata.after])).toEqual([
      ['active', 'inactive'],
      ['inactive', 'active'],
    ]);
    await placeOrder();
    const res = await admin.delete(`/api/v1/admin/payment-methods/${await methodId('bkash')}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PAYMENT_METHOD_IN_USE');
    const usage = (await admin.get('/api/v1/admin/payment-methods')).body.data.methods.find(
      (m) => m.code === 'bkash',
    ).usage;
    expect(usage).toEqual({ orders: 1, submissions: 0 });
  });
});

describe('checkout with payment methods', () => {
  it('offers only active, configured methods; COD stays the default', async () => {
    await customer.post('/api/v1/cart/items', { slug: product.slug, sku: 'TEE-1', quantity: 1 });
    const quote = async (body = {}) =>
      (
        await customer.post('/api/v1/checkout/quote', {
          address: newAddress(),
          shippingMethod: 'standard',
          ...body,
        })
      ).body.data.quote;
    let q = await quote();
    expect(q.paymentMethods.map((m) => m.code)).toEqual(['cod']);
    expect(q.paymentMethod.code).toBe('cod');
    expect(q.canPlaceOrder).toBe(true);

    await activateBkash();
    q = await quote({ paymentMethod: 'bkash' });
    expect(q.paymentMethods.map((m) => m.code)).toEqual(['cod', 'bkash']);
    expect(q.paymentMethod).toMatchObject({
      code: 'bkash',
      accountNumber: BKASH_NUMBER,
      accountType: 'merchant',
      requireTransactionId: true,
    });
    q = await quote({ paymentMethod: 'nagad' });
    expect(q.canPlaceOrder).toBe(false);
    expect(q.issues.map((i) => i.code)).toContain('payment_method_unavailable');
  });

  it('places a bKash order as unpaid and refuses inactive methods', async () => {
    await activateBkash();
    const order = await placeOrder();
    // Lists carry the method too (customer and staff).
    const mine = (await customer.get('/api/v1/orders')).body.data[0];
    expect(mine).toMatchObject({ paymentKind: 'manual', paymentMethodName: 'bKash' });
    const staffRow = (await orderManager.get('/api/v1/admin/orders')).body.data[0];
    expect(staffRow).toMatchObject({ paymentKind: 'manual', paymentMethodName: 'bKash' });
    expect(order).toMatchObject({
      paymentMethod: 'bkash',
      paymentMethodName: 'bKash',
      paymentKind: 'manual',
      paymentStatus: 'unpaid',
    });
    await customer.post('/api/v1/cart/items', { slug: product.slug, sku: 'TEE-1', quantity: 2 });
    const res = await customer
      .post('/api/v1/orders', {
        address: newAddress(),
        shippingMethod: 'standard',
        expectedTotal: 5500,
        paymentMethod: 'nagad',
      })
      .set('Idempotency-Key', randomUUID());
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PAYMENT_METHOD_UNAVAILABLE');
  });

  it('keeps COD working when COD has no configuration document (pre-Phase-8 database)', async () => {
    await PaymentMethod.deleteOne({ code: 'cod' });
    const order = await placeOrder(customer, 'cod');
    expect(order).toMatchObject({ paymentMethod: 'cod', paymentKind: 'cash_on_delivery' });
  });

  it('a deactivated COD is no longer offered', async () => {
    await admin.patch(`/api/v1/admin/payment-methods/${await methodId('cod')}`, {
      status: 'inactive',
    });
    await customer.post('/api/v1/cart/items', { slug: product.slug, sku: 'TEE-1', quantity: 2 });
    const res = await customer
      .post('/api/v1/orders', {
        address: newAddress(),
        shippingMethod: 'standard',
        expectedTotal: 5500,
      })
      .set('Idempotency-Key', randomUUID());
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PAYMENT_METHOD_UNAVAILABLE');
  });
});

describe('customer payment submission', () => {
  let order;
  beforeEach(async () => {
    await activateBkash();
    order = await placeOrder();
  });

  it('shows how to pay and the amount due on the order', async () => {
    const res = await customer.get(`/api/v1/orders/${order.orderNumber}`);
    expect(res.body.data.order.payment).toMatchObject({
      kind: 'manual',
      amountDue: 5500,
      canSubmit: true,
      method: { code: 'bkash', accountNumber: BKASH_NUMBER },
      submissions: [],
    });
  });

  it('accepts details, derives the amount from the order and marks the order submitted', async () => {
    const sub = await submitted(order.orderNumber, {
      transactionId: ' 8n7a-6b5c 9d ',
      senderPhone: '+8801712345678',
      reference: 'Paid from my sister’s phone',
    });
    expect(sub).toMatchObject({
      transactionId: '8N7A6B5C9D',
      amount: 5500,
      status: 'submitted',
      attempt: 1,
      method: { code: 'bkash', accountNumber: BKASH_NUMBER },
      currency: 'BDT',
    });
    const stored = await Order.findOne({ orderNumber: order.orderNumber }).lean();
    expect(stored.paymentStatus).toBe('submitted');
    expect(stored.totals.currency).toBe('BDT');
    const audit = await AuditLog.findOne({ action: 'payment.submitted' }).lean();
    expect(audit.metadata).toMatchObject({
      orderNumber: order.orderNumber,
      amount: 5500,
      attempt: 1,
    });
  });

  it('rejects client-controlled amount, status, method and order fields (strict body)', async () => {
    for (const extra of [
      { amount: 1 },
      { status: 'verified' },
      { paymentStatus: 'paid' },
      { method: 'nagad' },
      { orderId: '507f1f77bcf86cd799439011' },
      { accountNumber: '0170' },
    ]) {
      const res = await submit(order.orderNumber, { ...VALID, ...extra });
      expect(res.status, JSON.stringify(extra)).toBe(400);
    }
    expect((await Order.findOne({ orderNumber: order.orderNumber }).lean()).paymentStatus).toBe(
      'unpaid',
    );
  });

  it('validates the transaction id and the configured required fields', async () => {
    expect((await submit(order.orderNumber, { senderPhone: VALID.senderPhone })).status).toBe(400);
    expect(
      (await submit(order.orderNumber, { transactionId: 'ab', senderPhone: VALID.senderPhone }))
        .status,
    ).toBe(400);
    expect(
      (
        await submit(order.orderNumber, {
          transactionId: 'ABC$%^123',
          senderPhone: VALID.senderPhone,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await submit(order.orderNumber, {
          transactionId: 'A'.repeat(41),
          senderPhone: VALID.senderPhone,
        })
      ).status,
    ).toBe(400);
    const noPhone = await submit(order.orderNumber, { transactionId: 'ABC123456' });
    expect(noPhone.status).toBe(400);
    expect(noPhone.body.error.details[0].path).toBe('body.senderPhone');
    expect((await submit(order.orderNumber, { ...VALID, senderPhone: 'not a phone' })).status).toBe(
      400,
    );
  });

  it('only the owner can submit; staff and guests cannot', async () => {
    expect((await submit(order.orderNumber, VALID, other)).status).toBe(404);
    expect((await submit(order.orderNumber, VALID, orderManager)).status).toBe(403);
    expect(
      (await request(app).post(`/api/v1/orders/${order.orderNumber}/payments`).send(VALID)).status,
    ).toBe(401);
    expect((await submit('ORD-260101-AAAAAA', VALID)).status).toBe(404);
  });

  it('refuses a second submission while one is pending, and duplicate transaction ids', async () => {
    await submitted(order.orderNumber);
    const again = await submit(order.orderNumber, { ...VALID, transactionId: 'OTHER12345' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('PAYMENT_ALREADY_SUBMITTED');

    const second = await placeOrder();
    const dup = await submit(second.orderNumber, VALID);
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_TRANSACTION_ID');
    expect((await Order.findOne({ orderNumber: second.orderNumber }).lean()).paymentStatus).toBe(
      'unpaid',
    );
  });

  it('two parallel submissions for one order: exactly one is accepted', async () => {
    const results = await Promise.all([
      submit(order.orderNumber, VALID),
      submit(order.orderNumber, { ...VALID, transactionId: 'ZZZ999888' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await PaymentSubmission.countDocuments({ orderNumber: order.orderNumber })).toBe(1);
  });

  it('COD, cancelled and paid orders take no submission', async () => {
    const cod = await placeOrder(customer, 'cod');
    const codRes = await submit(cod.orderNumber, VALID);
    expect(codRes.status).toBe(409);
    expect(codRes.body.error.code).toBe('PAYMENT_SUBMISSION_NOT_ALLOWED');

    const cancelled = await placeOrder();
    expect((await customer.post(`/api/v1/orders/${cancelled.orderNumber}/cancel`, {})).status).toBe(
      200,
    );
    expect(
      (await submit(cancelled.orderNumber, { ...VALID, transactionId: 'CAN123456' })).body.error
        .code,
    ).toBe('PAYMENT_SUBMISSION_NOT_ALLOWED');
  });

  it('screenshots: validated, re-encoded, stored privately, served only to the owner and staff', async () => {
    await activateBkash({ screenshotPolicy: 'required' });
    const noFile = await submit(order.orderNumber, VALID);
    expect(noFile.status).toBe(400);
    expect(noFile.body.error.details[0].path).toBe('file');
    const fake = await submitWithFile(order.orderNumber, Buffer.from('not an image at all'), VALID);
    expect(fake.status).toBe(400);
    expect(fake.body.error.code).toBe('INVALID_IMAGE');

    const res = await submitWithFile(order.orderNumber, await png(), VALID);
    expect(res.status).toBe(201);
    const sub = res.body.data.submission;
    expect(sub.hasScreenshot).toBe(true);
    const doc = await PaymentSubmission.findById(sub.id).lean();
    expect(doc.screenshot).toMatchObject({ mimeType: 'image/webp', width: 40, height: 60 });
    expect(doc.screenshot.url).toBeUndefined();
    // Stored under the bucket's private prefix only: never under public/ (CloudFront), no ACL,
    // never cached, and no URL anywhere.
    expect(fakeS3.keys('private/payments/')).toContain(`private/payments/${doc.screenshot.key}`);
    expect(fakeS3.keys('public/')).not.toContain(`public/${doc.screenshot.key}`);
    const object = fakeS3.objects.get(`shop-test-bucket/private/payments/${doc.screenshot.key}`);
    expect(object).toMatchObject({ contentType: 'image/webp', cacheControl: 'private, no-store' });
    expect(object.acl).toBeNull();
    expect(JSON.stringify(res.body)).not.toMatch(/cloudfront|cdn\.test\.example|private\/payments/);
    expect((await request(app).get(`/uploads-private/${doc.screenshot.key}`)).status).toBe(404);

    const path = `/api/v1/orders/${order.orderNumber}/payments/${sub.id}/screenshot`;
    // Authorized: a 302 to a 60-second presigned URL of exactly this private object. The
    // redirect is never cached and sends no referrer; the response never carries the image.
    const own = await customer.get(path);
    expect(own.status).toBe(302);
    expect(own.headers['cache-control']).toBe('no-store');
    expect(own.headers['referrer-policy']).toBe('no-referrer');
    const signed = new URL(own.headers.location);
    expect(signed.pathname).toContain(`private/payments/${doc.screenshot.key}`);
    expect(signed.searchParams.get('X-Amz-Expires')).toBe('60');
    expect(signed.searchParams.get('X-Amz-Signature')).toBeTruthy();
    expect(signed.href).not.toMatch(/cdn\.test\.example|test-only-not-a-real-secret/);
    expect(own.body).toEqual({});
    // Unauthorized: no URL is ever generated.
    for (const [who, status] of [
      [other, 404],
      [request(app), 401],
    ]) {
      const res2 = await who.get(path);
      expect(res2.status).toBe(status);
      expect(res2.headers.location).toBeUndefined();
    }
    const adminPath = `/api/v1/admin/payments/${sub.id}/screenshot`;
    const staffView = await support.get(adminPath);
    expect(staffView.status).toBe(302);
    expect(new URL(staffView.headers.location).pathname).toContain(
      `private/payments/${doc.screenshot.key}`,
    );
    const refused = await catalog.get(adminPath);
    expect([refused.status, refused.headers.location]).toEqual([403, undefined]);
  });

  it('screenshots: a screenshot whose object is not in S3 (e.g. stored on disk before) is a 404', async () => {
    await activateBkash({ screenshotPolicy: 'required' });
    const res = await submitWithFile(order.orderNumber, await png(), VALID);
    const doc = await PaymentSubmission.findById(res.body.data.submission.id).lean();
    fakeS3.objects.delete(`shop-test-bucket/private/payments/${doc.screenshot.key}`);
    const view = await support.get(`/api/v1/admin/payments/${doc._id}/screenshot`);
    expect([view.status, view.body.error.code]).toEqual([404, 'SCREENSHOT_NOT_FOUND']);
    expect(view.headers.location).toBeUndefined();
  });

  it('screenshots: an S3 failure is a 503 and records nothing (no local fallback)', async () => {
    await activateBkash({ screenshotPolicy: 'required' });
    fakeS3.failNext();
    const res = await submitWithFile(order.orderNumber, await png(), VALID);
    expect([res.status, res.body.error.code]).toEqual([503, 'STORAGE_UNAVAILABLE']);
    expect(await PaymentSubmission.countDocuments()).toBe(0);
    expect((await Order.findOne({ orderNumber: order.orderNumber }).lean()).paymentStatus).toBe(
      'unpaid',
    );

    // Reading fails the same way: staff get a 503, not a broken image or a local file.
    const ok = await submitWithFile(order.orderNumber, await png(), VALID);
    expect(ok.status).toBe(201);
    fakeS3.failNext();
    const read = await support.get(
      `/api/v1/admin/payments/${ok.body.data.submission.id}/screenshot`,
    );
    expect([read.status, read.body.error.code]).toEqual([503, 'STORAGE_UNAVAILABLE']);
  });

  it('a method without screenshots refuses a file', async () => {
    await activateBkash({ screenshotPolicy: 'none' });
    const res = await submitWithFile(order.orderNumber, await png(), VALID);
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('file');
  });

  it('the customer can withdraw before review starts, not after', async () => {
    const sub = await submitted(order.orderNumber);
    const path = `/api/v1/orders/${order.orderNumber}/payments/${sub.id}/withdraw`;
    expect((await other.post(path)).status).toBe(404);
    expect((await customer.post(path)).status).toBe(200);
    expect((await Order.findOne({ orderNumber: order.orderNumber }).lean()).paymentStatus).toBe(
      'unpaid',
    );
    // The transaction id is released by the withdrawal.
    const again = await submitted(order.orderNumber);
    expect(again.attempt).toBe(2);
    expect((await orderManager.post(`/api/v1/admin/payments/${again.id}/review`)).status).toBe(200);
    const late = await customer.post(
      `/api/v1/orders/${order.orderNumber}/payments/${again.id}/withdraw`,
    );
    expect(late.status).toBe(409);
  });

  it('the customer cannot cancel once payment details were sent', async () => {
    await submitted(order.orderNumber);
    const detail = (await customer.get(`/api/v1/orders/${order.orderNumber}`)).body.data.order;
    expect(detail.canCancel).toBe(false);
    const res = await customer.post(`/api/v1/orders/${order.orderNumber}/cancel`, {});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ORDER_NOT_CANCELLABLE');
  });

  it('is rate limited per customer', async () => {
    const limited = createTestApp({ paymentRateLimit: { windowMs: 60_000, limit: 2 } });
    const c = await signedInCustomer(limited);
    const statuses = [];
    for (let i = 0; i < 3; i += 1) {
      statuses.push((await c.post(`/api/v1/orders/${order.orderNumber}/payments`, VALID)).status);
    }
    expect(statuses).toEqual([404, 404, 429]);
  });
});

describe('staff verification', () => {
  let order;
  let sub;
  beforeEach(async () => {
    await activateBkash();
    order = await placeOrder();
    sub = await submitted(order.orderNumber);
  });
  const orderDoc = () => Order.findOne({ orderNumber: order.orderNumber }).lean();

  it('permissions: support reads only; catalog sees nothing; customers are refused', async () => {
    expect((await support.get('/api/v1/admin/payments')).status).toBe(200);
    expect((await support.post(`/api/v1/admin/payments/${sub.id}/approve`, {})).status).toBe(403);
    expect(
      (await support.post(`/api/v1/admin/payments/${sub.id}/reject`, { reason: 'No' })).status,
    ).toBe(403);
    expect((await support.post(`/api/v1/admin/payments/${sub.id}/review`)).status).toBe(403);
    expect((await catalog.get('/api/v1/admin/payments')).status).toBe(403);
    expect((await catalog.get(`/api/v1/admin/payments/${sub.id}`)).status).toBe(403);
    expect((await customer.post(`/api/v1/admin/payments/${sub.id}/approve`, {})).status).toBe(403);
    expect((await orderDoc()).paymentStatus).toBe('submitted');
  });

  it('approves once: submission verified, order paid, stock and order status untouched', async () => {
    const stockBefore = await stockOf(product._id, 'TEE-1');
    const res = await orderManager.post(`/api/v1/admin/payments/${sub.id}/approve`, {
      note: 'Matched in the merchant app',
    });
    expect(res.status).toBe(200);
    expect(res.body.data.payment).toMatchObject({
      status: 'verified',
      decidedBy: { id: expect.any(String) },
    });
    const o = await orderDoc();
    expect(o).toMatchObject({ paymentStatus: 'paid', status: 'pending' });
    expect(o.payment.transactionId).toBe('8N7A6B5C9D');
    expect(o.payment.submission.toString()).toBe(sub.id);
    expect(await stockOf(product._id, 'TEE-1')).toBe(stockBefore);

    const again = await orderManager.post(`/api/v1/admin/payments/${sub.id}/approve`, {});
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('PAYMENT_STATE_CONFLICT');
    expect(await AuditLog.countDocuments({ action: 'payment.verified' })).toBe(1);

    // The customer sees it verified; a verified transaction id can never be claimed again.
    const view = (await customer.get(`/api/v1/orders/${order.orderNumber}`)).body.data.order;
    expect(view.paymentStatus).toBe('paid');
    expect(view.payment).toMatchObject({ amountDue: 0, canSubmit: false });
    expect(view.payment.submissions[0]).not.toHaveProperty('verificationNote');
    const second = await placeOrder();
    expect((await submit(second.orderNumber, VALID)).body.error.code).toBe(
      'DUPLICATE_TRANSACTION_ID',
    );
  });

  it('concurrent approvals: exactly one succeeds', async () => {
    const results = await Promise.all([
      orderManager.post(`/api/v1/admin/payments/${sub.id}/approve`, {}),
      admin.post(`/api/v1/admin/payments/${sub.id}/approve`, {}),
      orderManager.post(`/api/v1/admin/payments/${sub.id}/approve`, {}),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(await AuditLog.countDocuments({ action: 'payment.verified' })).toBe(1);
    const doc = await PaymentSubmission.findById(sub.id).lean();
    expect(doc.statusHistory.filter((h) => h.to === 'verified')).toHaveLength(1);
  });

  it('approve vs reject at once: one decision wins', async () => {
    const results = await Promise.all([
      orderManager.post(`/api/v1/admin/payments/${sub.id}/approve`, {}),
      admin.post(`/api/v1/admin/payments/${sub.id}/reject`, { reason: 'Amount does not match' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const o = await orderDoc();
    const s = await PaymentSubmission.findById(sub.id).lean();
    expect(o.paymentStatus).toBe(s.status === 'verified' ? 'paid' : 'rejected');
  });

  it('reject needs a reason; the customer sees it and resubmits (same id allowed again)', async () => {
    expect((await orderManager.post(`/api/v1/admin/payments/${sub.id}/reject`, {})).status).toBe(
      400,
    );
    expect((await orderManager.post(`/api/v1/admin/payments/${sub.id}/review`)).status).toBe(200);
    expect((await orderDoc()).paymentStatus).toBe('under_review');
    const res = await orderManager.post(`/api/v1/admin/payments/${sub.id}/reject`, {
      reason: 'The sender number does not match',
    });
    expect(res.status).toBe(200);
    expect((await orderDoc()).paymentStatus).toBe('rejected');

    const view = (await customer.get(`/api/v1/orders/${order.orderNumber}`)).body.data.order
      .payment;
    expect(view.canSubmit).toBe(true);
    expect(view.submissions[0]).toMatchObject({
      status: 'rejected',
      rejectionReason: 'The sender number does not match',
    });
    expect(JSON.stringify(view)).not.toMatch(/decidedBy|reviewStartedBy/);

    const again = await submitted(order.orderNumber, { ...VALID, senderPhone: '+8801812345678' });
    expect(again.attempt).toBe(2);
    expect(await AuditLog.countDocuments({ action: 'payment.resubmitted' })).toBe(1);
    expect(await AuditLog.countDocuments({ action: 'payment.rejected' })).toBe(1);
    expect((await orderManager.post(`/api/v1/admin/payments/${again.id}/approve`, {})).status).toBe(
      200,
    );
    // History is kept: both submissions, never deleted.
    expect(await PaymentSubmission.countDocuments({ orderNumber: order.orderNumber })).toBe(2);
    const detail = await orderManager.get(`/api/v1/admin/payments/${again.id}`);
    expect(detail.body.data.history.map((h) => h.status)).toEqual(['verified', 'rejected']);
    expect(detail.body.data.sameTransactionId).toHaveLength(1);
  });

  it('staff cancel closes the open submission and voids the payment; approval is then refused', async () => {
    const res = await orderManager.post(`/api/v1/admin/orders/${(await orderDoc())._id}/cancel`, {
      reason: 'Customer asked by phone',
    });
    expect(res.status).toBe(200);
    expect((await orderDoc()).paymentStatus).toBe('voided');
    expect((await PaymentSubmission.findById(sub.id).lean()).status).toBe('cancelled');
    expect((await orderManager.post(`/api/v1/admin/payments/${sub.id}/approve`, {})).status).toBe(
      409,
    );
  });

  it('a manual order ships only after verification', async () => {
    const id = (await orderDoc())._id;
    for (const s of ['confirmed', 'processing']) {
      expect(
        (await orderManager.post(`/api/v1/admin/orders/${id}/status`, { status: s })).status,
      ).toBe(200);
    }
    const detail = (await orderManager.get(`/api/v1/admin/orders/${id}`)).body.data.order;
    expect(detail.allowedActions?.transitions ?? detail.actions?.transitions ?? []).not.toContain(
      'shipped',
    );
    const early = await orderManager.post(`/api/v1/admin/orders/${id}/status`, {
      status: 'shipped',
    });
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('PAYMENT_STATE_CONFLICT');
    await orderManager.post(`/api/v1/admin/payments/${sub.id}/approve`, {});
    expect(
      (await orderManager.post(`/api/v1/admin/orders/${id}/status`, { status: 'shipped' })).status,
    ).toBe(200);
    // Manual payments are never "recorded" like COD cash.
    expect(
      (await orderManager.post(`/api/v1/admin/orders/${id}/payment`, { status: 'paid' })).status,
    ).toBe(409);
  });

  it('lists with filters and reports dashboard stats', async () => {
    const second = await placeOrder(other);
    const subB = (
      await submit(
        second.orderNumber,
        { transactionId: 'NAGAD12345', senderPhone: VALID.senderPhone },
        other,
      )
    ).body.data.submission;
    await orderManager.post(`/api/v1/admin/payments/${sub.id}/approve`, {});
    const list = (q) => orderManager.get(`/api/v1/admin/payments${q}`).then((r) => r.body);

    expect((await list('')).data).toHaveLength(2);
    expect((await list('?status=verified')).data.map((p) => p.id)).toEqual([sub.id]);
    expect((await list('?transactionId=nagad-12345')).data.map((p) => p.id)).toEqual([subB.id]);
    expect(
      (await list(`?orderNumber=${order.orderNumber.slice(0, 10).toLowerCase()}`)).data.length,
    ).toBeGreaterThanOrEqual(1);
    const email = (await Order.findOne({ orderNumber: second.orderNumber }).lean()).customer.email;
    expect((await list(`?email=${encodeURIComponent(email)}`)).data.map((p) => p.id)).toEqual([
      subB.id,
    ]);
    expect((await list('?name=.*')).data).toHaveLength(0); // regex is escaped
    expect((await list('?method=bkash&limit=1')).meta).toMatchObject({ total: 2, totalPages: 2 });
    expect((await orderManager.get('/api/v1/admin/payments?status=paid')).status).toBe(400);
    expect((await orderManager.get('/api/v1/admin/payments?sort=customer.email')).status).toBe(400);

    const stats = (await orderManager.get('/api/v1/admin/payments/stats')).body.data.stats;
    expect(stats).toMatchObject({
      total: 2,
      pending: 1,
      verified: 1,
      rejected: 0,
      submittedToday: 2,
      verifiedAmount: 5500,
      currency: 'BDT',
    });
  });
});

// ---------------------------------------------------------------------------------------------

describe('SSLCommerz (gateway, not integrated)', () => {
  const sslId = () => methodId('sslcommerz');

  it('admins and order managers can view its configuration; it is disabled', async () => {
    for (const as of [admin, orderManager]) {
      const res = await as.get(`/api/v1/admin/payment-methods/${await sslId()}`);
      expect(res.status).toBe(200);
      expect(res.body.data.method).toMatchObject({
        code: 'sslcommerz',
        displayName: 'SSLCommerz',
        kind: 'gateway',
        provider: 'sslcommerz',
        integrated: false,
        status: 'inactive',
      });
    }
  });

  it('cannot be enabled while the integration does not exist (409, nothing changes)', async () => {
    const res = await admin.patch(`/api/v1/admin/payment-methods/${await sslId()}`, {
      status: 'active',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PAYMENT_GATEWAY_NOT_INTEGRATED');
    expect((await PaymentMethod.findOne({ code: 'sslcommerz' }).lean()).status).toBe('inactive');
    expect(await AuditLog.countDocuments({ 'metadata.code': 'sslcommerz' })).toBe(0);
    // No manual account or submission settings; name and description stay editable.
    for (const body of [
      { accountNumber: '0123456789' },
      { instructions: 'Send money to…' },
      { requireTransactionId: true },
    ]) {
      expect(
        (await admin.patch(`/api/v1/admin/payment-methods/${await sslId()}`, body)).status,
      ).toBe(400);
    }
    const renamed = await admin.patch(`/api/v1/admin/payment-methods/${await sslId()}`, {
      description: 'Coming later',
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body.data.method.status).toBe('inactive');
    // Part of the configuration: never deleted.
    const del = await admin.delete(`/api/v1/admin/payment-methods/${await sslId()}`);
    expect(del.status).toBe(409);
    expect(await PaymentMethod.exists({ code: 'sslcommerz' })).toBeTruthy();
  });

  it('is never offered or usable at checkout, even if its document is forced active', async () => {
    await activateBkash();
    // Simulates a direct database edit: the API still refuses the gateway.
    await PaymentMethod.updateOne({ code: 'sslcommerz' }, { $set: { status: 'active' } });
    await customer.post('/api/v1/cart/items', { slug: product.slug, sku: 'TEE-1', quantity: 2 });
    const quote = (
      await customer.post('/api/v1/checkout/quote', {
        address: newAddress(),
        shippingMethod: 'standard',
        paymentMethod: 'sslcommerz',
      })
    ).body.data.quote;
    expect(quote.paymentMethods.map((m) => m.code)).toEqual(['cod', 'bkash']);
    expect(quote.canPlaceOrder).toBe(false);
    expect(quote.issues.map((i) => i.code)).toContain('payment_method_unavailable');

    const res = await customer
      .post('/api/v1/orders', {
        address: newAddress(),
        shippingMethod: 'standard',
        expectedTotal: 5500,
        paymentMethod: 'sslcommerz',
      })
      .set('Idempotency-Key', randomUUID());
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PAYMENT_METHOD_UNAVAILABLE');
    expect(await Order.countDocuments({})).toBe(0);
    expect(await stockOf(product._id, 'TEE-1')).toBe(10);
  });

  it('a gateway order (e.g. imported) takes no manual submission, is never paid by it and cannot ship unpaid', async () => {
    await activateBkash();
    const order = await placeOrder();
    await Order.updateOne(
      { orderNumber: order.orderNumber },
      {
        $set: {
          paymentMethod: 'sslcommerz',
          'paymentDetails.kind': 'gateway',
          'paymentDetails.displayName': 'SSLCommerz',
        },
      },
    );
    const res = await submit(order.orderNumber, VALID);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PAYMENT_SUBMISSION_NOT_ALLOWED');
    expect(await PaymentSubmission.countDocuments({})).toBe(0);
    const detail = (await customer.get(`/api/v1/orders/${order.orderNumber}`)).body.data.order;
    expect(detail.payment).toMatchObject({ kind: 'gateway', canSubmit: false });
    expect(detail.canCancel).toBe(true); // nothing was paid

    const staffOrder = await Order.findOne({ orderNumber: order.orderNumber }).lean();
    for (const status of ['confirmed', 'processing']) {
      expect(
        (await orderManager.post(`/api/v1/admin/orders/${staffOrder._id}/status`, { status }))
          .status,
      ).toBe(200);
    }
    const ship = await orderManager.post(`/api/v1/admin/orders/${staffOrder._id}/status`, {
      status: 'shipped',
    });
    expect(ship.status).toBe(409);
    // Staff cannot mark it paid by hand either (that is for COD cash only).
    const record = await orderManager.post(`/api/v1/admin/orders/${staffOrder._id}/payment`, {
      status: 'paid',
    });
    expect(record.status).toBe(409);
    expect((await Order.findById(staffOrder._id).lean()).paymentStatus).toBe('unpaid');
  });
});

describe('disabled payment methods', () => {
  it('a disabled bKash disappears from checkout and is refused by the API', async () => {
    await activateBkash();
    const order = await placeOrder();
    const id = await methodId('bkash');
    expect(
      (await admin.patch(`/api/v1/admin/payment-methods/${id}`, { status: 'inactive' })).status,
    ).toBe(200);

    await customer.post('/api/v1/cart/items', { slug: product.slug, sku: 'TEE-1', quantity: 2 });
    const quote = (
      await customer.post('/api/v1/checkout/quote', {
        address: newAddress(),
        shippingMethod: 'standard',
      })
    ).body.data.quote;
    expect(quote.paymentMethods.map((m) => m.code)).toEqual(['cod']);
    const placed = await customer
      .post('/api/v1/orders', {
        address: newAddress(),
        shippingMethod: 'standard',
        expectedTotal: 5500,
        paymentMethod: 'bkash',
      })
      .set('Idempotency-Key', randomUUID());
    expect(placed.status).toBe(409);
    expect(placed.body.error.code).toBe('PAYMENT_METHOD_UNAVAILABLE');

    // An existing bKash order cannot submit while the method is off.
    const res = await submit(order.orderNumber, VALID);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PAYMENT_METHOD_UNAVAILABLE');
    expect((await Order.findOne({ orderNumber: order.orderNumber }).lean()).paymentStatus).toBe(
      'unpaid',
    );
  });

  it('Nagad works end to end once configured: submit, staff verify, order paid', async () => {
    const res = await admin.patch(`/api/v1/admin/payment-methods/${await methodId('nagad')}`, {
      accountNumber: '01800-000000',
    });
    expect(res.body.data.method).toMatchObject({
      status: 'active',
      checkout: { offered: true, reason: null },
    });
    const order = await placeOrder(customer, 'nagad');
    const sub = await submitted(order.orderNumber);
    expect(sub).toMatchObject({ amount: 5500, currency: 'BDT', method: { code: 'nagad' } });
    expect((await orderManager.post(`/api/v1/admin/payments/${sub.id}/approve`, {})).status).toBe(
      200,
    );
    expect((await Order.findOne({ orderNumber: order.orderNumber }).lean()).paymentStatus).toBe(
      'paid',
    );
  });
});

describe('store currency (BDT) and historical orders', () => {
  it('quotes, orders and submissions are in BDT', async () => {
    await activateBkash();
    await customer.post('/api/v1/cart/items', { slug: product.slug, sku: 'TEE-1', quantity: 1 });
    const cart = (await customer.get('/api/v1/cart')).body.data.cart;
    expect(cart.currency).toBe('BDT');
    const quote = (
      await customer.post('/api/v1/checkout/quote', {
        address: newAddress(),
        shippingMethod: 'standard',
      })
    ).body.data.quote;
    expect(quote.totals.currency).toBe('BDT');
  });

  it('an order placed in USD keeps its currency and amounts, and takes no bKash submission', async () => {
    await activateBkash();
    const order = await placeOrder();
    // A historical order snapshot (placed while the store used USD).
    await Order.updateOne(
      { orderNumber: order.orderNumber },
      { $set: { 'totals.currency': 'USD' } },
    );
    const before = await Order.findOne({ orderNumber: order.orderNumber }).lean();

    const detail = (await customer.get(`/api/v1/orders/${order.orderNumber}`)).body.data.order;
    expect(detail.totals).toMatchObject({ currency: 'USD', grandTotal: 5500 });
    expect(detail.payment).toMatchObject({ currency: 'USD', amountDue: 5500, canSubmit: false });
    const listed = (await customer.get('/api/v1/orders')).body.data[0];
    expect(listed).toMatchObject({ currency: 'USD', grandTotal: 5500 });
    const staff = (await orderManager.get(`/api/v1/admin/orders/${before._id}`)).body.data.order;
    expect(staff.totals).toMatchObject({ currency: 'USD', grandTotal: 5500 });

    const res = await submit(order.orderNumber, VALID);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PAYMENT_SUBMISSION_NOT_ALLOWED');
    // Nothing about the historical order was rewritten.
    const after = await Order.findOne({ orderNumber: order.orderNumber }).lean();
    expect(after.totals).toEqual(before.totals);
    expect(after.items).toEqual(before.items);
    expect(after.paymentStatus).toBe('unpaid');
  });

  it('dashboard stats never add amounts from another currency', async () => {
    await activateBkash();
    const a = await placeOrder();
    const b = await placeOrder(other);
    const subA = await submitted(a.orderNumber);
    const subB = (
      await submit(
        b.orderNumber,
        { transactionId: 'OTHER12345', senderPhone: VALID.senderPhone },
        other,
      )
    ).body.data.submission;
    for (const s of [subA, subB]) {
      expect((await orderManager.post(`/api/v1/admin/payments/${s.id}/approve`, {})).status).toBe(
        200,
      );
    }
    await PaymentSubmission.updateOne({ _id: subB.id }, { $set: { currency: 'USD' } });
    const stats = (await orderManager.get('/api/v1/admin/payments/stats')).body.data.stats;
    expect(stats).toMatchObject({ verified: 2, verifiedAmount: 5500, currency: 'BDT' });
  });
});
