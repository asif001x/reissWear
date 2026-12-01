import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { AuditLog } from '../../audit/auditLog.model.js';
import { InventoryMovement } from '../../inventory/inventoryMovement.model.js';
import { Product } from '../../products/product.model.js';
import { Role } from '../../roles/role.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { Order } from '../order.model.js';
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

useTestDatabase();
const app = createTestApp();
const ADMIN = '/api/v1/admin/orders';

let customer;
let manager;
let tee;
beforeEach(async () => {
  await seedSystemRoles();
  customer = await signedInCustomer(app);
  manager = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.ORDER_MANAGER });
  tee = await sellableProduct({
    name: 'Organic Tee',
    variants: [{ sku: 'TEE-1', price: 2500, stock: 5 }],
  });
  await shippingMethod();
});

/** Places an order of `quantity` tees for `as` and returns it (customer shape). */
async function placeOrder(as = customer, quantity = 2) {
  await as.post('/api/v1/cart/items', { slug: tee.slug, sku: 'TEE-1', quantity });
  const res = await as
    .post('/api/v1/orders', {
      address: newAddress(),
      shippingMethod: 'standard',
      expectedTotal: 2500 * quantity + 500,
      customerNote: 'Ring twice',
    })
    .set('Idempotency-Key', randomUUID());
  expect(res.status).toBe(201);
  return res.body.data.order;
}
const idOf = async (orderNumber) => (await Order.findOne({ orderNumber }))._id.toString();
const setStatus = (id, status, as = manager, note) =>
  as.post(`${ADMIN}/${id}/status`, { status, note });

describe('customer orders', () => {
  it('lists and shows only the customer’s own orders', async () => {
    const mine = await placeOrder();
    const other = await signedInCustomer(app);
    const theirs = await placeOrder(other, 1);

    const list = await customer.get('/api/v1/orders');
    expect(list.status).toBe(200);
    expect(list.body.data.map((o) => o.orderNumber)).toEqual([mine.orderNumber]);
    expect(list.body.data[0]).toMatchObject({
      status: 'pending',
      itemCount: 2,
      grandTotal: 5500,
      currency: 'BDT',
    });
    expect(list.body.meta).toMatchObject({ page: 1, total: 1 });

    expect((await customer.get(`/api/v1/orders/${mine.orderNumber}`)).status).toBe(200);
    // Another customer's order number is a 404, exactly like one that does not exist.
    const foreign = await customer.get(`/api/v1/orders/${theirs.orderNumber}`);
    expect([foreign.status, foreign.body.error.code]).toEqual([404, 'ORDER_NOT_FOUND']);
    expect((await customer.post(`/api/v1/orders/${theirs.orderNumber}/cancel`, {})).status).toBe(
      404,
    );
    expect((await customer.get('/api/v1/orders/not-a-number')).status).toBe(400);
    expect((await request(app).get('/api/v1/orders')).status).toBe(401);
    expect((await manager.get('/api/v1/orders')).status).toBe(403);
  });

  it('paginates and filters by status', async () => {
    await placeOrder(customer, 1);
    await placeOrder(customer, 1);
    const page = await customer.get('/api/v1/orders?limit=1&page=2');
    expect(page.body.data).toHaveLength(1);
    expect(page.body.meta).toMatchObject({ total: 2, totalPages: 2, hasNextPage: false });
    expect((await customer.get('/api/v1/orders?status=shipped')).body.data).toEqual([]);
    expect((await customer.get('/api/v1/orders?status=lost')).status).toBe(400);
  });

  it('a customer can cancel before processing; stock comes back once', async () => {
    const placed = await placeOrder();
    expect(await stockOf(tee._id, 'TEE-1')).toBe(3);
    const res = await customer.post(`/api/v1/orders/${placed.orderNumber}/cancel`, {
      reason: 'Ordered by mistake',
    });
    expect(res.status).toBe(200);
    expect(res.body.data.order).toMatchObject({
      status: 'cancelled',
      paymentStatus: 'voided',
      canCancel: false,
      cancellation: { by: 'customer', reason: 'Ordered by mistake' },
    });
    expect(res.body.data.order.statusHistory.map((h) => [h.from, h.to, h.by])).toEqual([
      [null, 'pending', 'customer'],
      ['pending', 'cancelled', 'customer'],
    ]);
    expect(await stockOf(tee._id, 'TEE-1')).toBe(5);
    const again = await customer.post(`/api/v1/orders/${placed.orderNumber}/cancel`, {});
    expect([again.status, again.body.error.code]).toEqual([409, 'ORDER_NOT_CANCELLABLE']);
    expect(await stockOf(tee._id, 'TEE-1')).toBe(5);
    const movements = await InventoryMovement.find({ reason: 'cancellation' }).lean();
    expect(movements.map((m) => [m.sku, m.delta, m.stockAfter])).toEqual([['TEE-1', 2, 5]]);
    const audit = await AuditLog.findOne({ action: 'order.cancelled' }).lean();
    expect(audit).toMatchObject({ actorType: 'customer' });
    expect(audit.metadata.restocked).toEqual([{ sku: 'TEE-1', quantity: 2 }]);
  });

  it('parallel cancellations restore stock only once', async () => {
    const placed = await placeOrder();
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        customer.post(`/api/v1/orders/${placed.orderNumber}/cancel`, {}),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409, 409]);
    expect(await stockOf(tee._id, 'TEE-1')).toBe(5);
    expect(await InventoryMovement.countDocuments({ reason: 'cancellation' })).toBe(1);
  });

  it('customers cannot cancel once processing starts, nor change status, totals or payment', async () => {
    const placed = await placeOrder();
    const id = await idOf(placed.orderNumber);
    await setStatus(id, 'confirmed');
    await setStatus(id, 'processing');
    const late = await customer.post(`/api/v1/orders/${placed.orderNumber}/cancel`, {});
    expect([late.status, late.body.error.code]).toEqual([409, 'ORDER_NOT_CANCELLABLE']);
    expect(
      (await customer.post(`/api/v1/orders/${placed.orderNumber}/cancel`, { status: 'pending' }))
        .status,
    ).toBe(400);
    // Customers have no route that changes an order, and admin routes refuse them.
    for (const path of ['status', 'payment', 'cancel', 'notes']) {
      expect((await customer.post(`${ADMIN}/${id}/${path}`, { status: 'delivered' })).status).toBe(
        403,
      );
    }
    expect(
      (await customer.patch(`/api/v1/orders/${placed.orderNumber}`, { totals: {} })).status,
    ).toBe(404);
    const stored = await Order.findById(id).lean();
    expect(stored).toMatchObject({
      status: 'processing',
      paymentStatus: 'unpaid',
      totals: { grandTotal: 5500 },
    });
  });

  it('never shows internal notes, staff identities or staff reasons to the customer', async () => {
    const placed = await placeOrder();
    const id = await idOf(placed.orderNumber);
    await manager.post(`${ADMIN}/${id}/notes`, { body: 'Customer sounded unsure on the phone' });
    await setStatus(id, 'confirmed', manager, 'Called the customer');
    await manager.post(`${ADMIN}/${id}/cancel`, { reason: 'Suspected fraud' });
    const seen = (await customer.get(`/api/v1/orders/${placed.orderNumber}`)).body.data.order;
    const text = JSON.stringify(seen);
    expect(text).not.toMatch(
      /unsure|Called the customer|fraud|internalNotes|"note"|"actor"|@example/,
    );
    expect(seen.cancellation).toMatchObject({ by: 'staff', reason: '' });
    expect(seen.statusHistory.map((h) => h.by)).toEqual(['customer', 'staff', 'staff']);
  });
});

describe('admin orders', () => {
  it('lists orders with search, filters, sort and pagination', async () => {
    const a = await placeOrder(customer, 1);
    const other = await signedInCustomer(app);
    const b = await placeOrder(other, 2);
    await setStatus(await idOf(b.orderNumber), 'confirmed');

    const all = await manager.get(ADMIN);
    expect(all.status).toBe(200);
    expect(all.body.data.map((o) => o.orderNumber)).toEqual([b.orderNumber, a.orderNumber]);
    expect(all.body.data[0]).toMatchObject({
      status: 'confirmed',
      grandTotal: 5500,
      itemCount: 2,
      shippingMethod: 'Standard delivery',
    });

    const byNumber = await manager.get(`${ADMIN}?q=${a.orderNumber.toLowerCase()}`);
    expect(byNumber.body.data.map((o) => o.orderNumber)).toEqual([a.orderNumber]);
    const prefix = await manager.get(
      `${ADMIN}?q=${encodeURIComponent(a.orderNumber.slice(0, 12))}`,
    );
    expect(prefix.body.data.map((o) => o.orderNumber)).toContain(a.orderNumber);
    const email = (await Order.findOne({ orderNumber: b.orderNumber })).customer.email;
    expect(
      (await manager.get(`${ADMIN}?q=${encodeURIComponent(email.toUpperCase())}`)).body.data.map(
        (o) => o.orderNumber,
      ),
    ).toEqual([b.orderNumber]);
    expect((await manager.get(`${ADMIN}?q=.*`)).body.data).toEqual([]);
    expect(
      (await manager.get(`${ADMIN}?status=confirmed`)).body.data.map((o) => o.orderNumber),
    ).toEqual([b.orderNumber]);
    expect((await manager.get(`${ADMIN}?paymentStatus=paid`)).body.data).toEqual([]);
    expect(
      (await manager.get(`${ADMIN}?sort=grandTotal`)).body.data.map((o) => o.grandTotal),
    ).toEqual([3000, 5500]);
    const today = new Date().toISOString().slice(0, 10);
    expect((await manager.get(`${ADMIN}?from=${today}&to=${today}`)).body.meta.total).toBe(2);
    expect((await manager.get(`${ADMIN}?from=2000-01-01&to=2000-01-02`)).body.meta.total).toBe(0);
    const paged = await manager.get(`${ADMIN}?limit=1&page=2`);
    expect(paged.body.data.map((o) => o.orderNumber)).toEqual([a.orderNumber]);
    for (const bad of [
      'status=lost',
      'sort=customer',
      'from=yesterday',
      'from=2026-02-02&to=2026-01-01',
      'q[$ne]=x',
    ]) {
      expect((await manager.get(`${ADMIN}?${bad}`)).status, bad).toBe(400);
    }
  });

  it('shows the full order to staff, with the allowed next actions', async () => {
    const placed = await placeOrder();
    const id = await idOf(placed.orderNumber);
    const res = await manager.get(`${ADMIN}/${id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.order).toMatchObject({
      orderNumber: placed.orderNumber,
      customer: {
        name: expect.any(String),
        email: expect.stringContaining('@'),
        phone: '+1 555 0100 200',
      },
      customerNote: 'Ring twice',
      items: [{ sku: 'TEE-1', productId: tee.id, quantity: 2 }],
      actions: { transitions: ['confirmed'], canCancel: true, canRecordPayment: false },
    });
    expect((await manager.get(`${ADMIN}/${'a'.repeat(24)}`)).status).toBe(404);
    expect((await manager.get(`${ADMIN}/nope`)).status).toBe(400);
  });

  it('follows the state machine and refuses other transitions', async () => {
    const placed = await placeOrder();
    const id = await idOf(placed.orderNumber);
    for (const [status, code] of [
      ['shipped', 'INVALID_STATUS_TRANSITION'],
      ['delivered', 'INVALID_STATUS_TRANSITION'],
    ]) {
      const res = await setStatus(id, status);
      expect([res.status, res.body.error.code]).toEqual([409, code]);
    }
    expect((await setStatus(id, 'cancelled')).status).toBe(400); // cancelling is its own action
    expect((await setStatus(id, 'pending')).status).toBe(400);
    for (const status of ['confirmed', 'processing', 'shipped', 'delivered']) {
      const res = await setStatus(id, status, manager, `Now ${status}`);
      expect(res.status, status).toBe(200);
      expect(res.body.data.order.status).toBe(status);
    }
    const delivered = (await manager.get(`${ADMIN}/${id}`)).body.data.order;
    expect(delivered.actions).toEqual({
      transitions: [],
      canCancel: false,
      canRecordPayment: true,
    });
    expect(delivered.statusHistory.at(-1)).toMatchObject({
      from: 'shipped',
      to: 'delivered',
      actorType: 'staff',
      note: 'Now delivered',
      actor: { name: expect.any(String) },
    });
    // A delivered order cannot go back, nor be cancelled.
    expect((await setStatus(id, 'processing')).body.error.code).toBe('INVALID_STATUS_TRANSITION');
    expect(
      (await manager.post(`${ADMIN}/${id}/cancel`, { reason: 'Too late' })).body.error.code,
    ).toBe('ORDER_NOT_CANCELLABLE');
    const stored = await Order.findById(id).lean();
    expect(stored.confirmedAt).toBeInstanceOf(Date);
    expect(stored.deliveredAt).toBeInstanceOf(Date);
    expect(await AuditLog.countDocuments({ action: 'order.status_changed' })).toBe(4);
  });

  it('concurrent status changes from one state: only one wins', async () => {
    const placed = await placeOrder();
    const id = await idOf(placed.orderNumber);
    const results = await Promise.all([
      setStatus(id, 'confirmed'),
      setStatus(id, 'confirmed'),
      setStatus(id, 'confirmed'),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect((await Order.findById(id)).statusHistory).toHaveLength(2);
  });

  it('staff cancellation needs a reason, restocks and is audited', async () => {
    const placed = await placeOrder();
    const id = await idOf(placed.orderNumber);
    await setStatus(id, 'confirmed');
    await setStatus(id, 'processing');
    expect((await manager.post(`${ADMIN}/${id}/cancel`, {})).status).toBe(400);
    const res = await manager.post(`${ADMIN}/${id}/cancel`, {
      reason: 'Out of stock at warehouse',
    });
    expect(res.status).toBe(200);
    expect(res.body.data.order).toMatchObject({
      status: 'cancelled',
      paymentStatus: 'voided',
      cancellation: { reason: 'Out of stock at warehouse', actorType: 'staff' },
      inventoryRestoredAt: expect.any(String),
    });
    expect(await stockOf(tee._id, 'TEE-1')).toBe(5);
    expect((await manager.post(`${ADMIN}/${id}/cancel`, { reason: 'Again' })).body.error.code).toBe(
      'ORDER_NOT_CANCELLABLE',
    );
    expect(await stockOf(tee._id, 'TEE-1')).toBe(5);
    const audit = await AuditLog.findOne({ action: 'order.cancelled' }).lean();
    expect(audit).toMatchObject({ actorType: 'staff', actorRole: 'order_manager' });
    expect(audit.metadata).toMatchObject({
      from: 'processing',
      reason: 'Out of stock at warehouse',
      restocked: [{ sku: 'TEE-1', quantity: 2 }],
    });
  });

  it('a removed variant is reported instead of restocked', async () => {
    const placed = await placeOrder();
    await Product.updateOne({ _id: tee._id }, { $pull: { variants: { sku: 'TEE-1' } } });
    const res = await customer.post(`/api/v1/orders/${placed.orderNumber}/cancel`, {});
    expect(res.status).toBe(200);
    const audit = await AuditLog.findOne({ action: 'order.cancelled' }).lean();
    expect(audit.metadata).toMatchObject({
      restocked: [],
      notRestocked: [{ sku: 'TEE-1', quantity: 2 }],
    });
  });

  it('records a cash-on-delivery payment once, after shipping', async () => {
    const placed = await placeOrder();
    const id = await idOf(placed.orderNumber);
    const early = await manager.post(`${ADMIN}/${id}/payment`, { status: 'paid' });
    expect([early.status, early.body.error.code]).toEqual([409, 'PAYMENT_STATE_CONFLICT']);
    for (const s of ['confirmed', 'processing', 'shipped']) await setStatus(id, s);
    expect((await manager.post(`${ADMIN}/${id}/payment`, { status: 'refunded' })).status).toBe(400);
    const res = await manager.post(`${ADMIN}/${id}/payment`, {
      status: 'paid',
      note: 'Courier collected',
    });
    expect(res.status).toBe(200);
    expect(res.body.data.order).toMatchObject({
      paymentStatus: 'paid',
      payment: { note: 'Courier collected', paidAt: expect.any(String) },
    });
    expect((await manager.post(`${ADMIN}/${id}/payment`, { status: 'paid' })).body.error.code).toBe(
      'PAYMENT_STATE_CONFLICT',
    );
    expect(await AuditLog.countDocuments({ action: 'order.payment_recorded' })).toBe(1);
    const customerView = (await customer.get(`/api/v1/orders/${placed.orderNumber}`)).body.data
      .order;
    expect(customerView.paymentStatus).toBe('paid');
  });

  it('adds internal notes; the audit entry does not copy the note text', async () => {
    const placed = await placeOrder();
    const id = await idOf(placed.orderNumber);
    const res = await manager.post(`${ADMIN}/${id}/notes`, { body: 'Customer phone: 555-1234' });
    expect(res.status).toBe(201);
    expect(res.body.data.order.internalNotes[0]).toMatchObject({
      body: 'Customer phone: 555-1234',
      author: { name: expect.any(String) },
    });
    expect((await manager.post(`${ADMIN}/${id}/notes`, { body: '   ' })).status).toBe(400);
    const audit = await AuditLog.findOne({ action: 'order.note_added' }).lean();
    expect(JSON.stringify(audit.metadata)).not.toContain('555-1234');
  });

  it('enforces order permissions per action', async () => {
    const placed = await placeOrder();
    const id = await idOf(placed.orderNumber);
    const support = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPPORT });
    const catalog = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.CATALOG_MANAGER });
    expect((await catalog.get(ADMIN)).status).toBe(403);
    expect((await catalog.get(`${ADMIN}/${id}`)).status).toBe(403);
    // Support reads orders and leaves notes, but does not change status, cancel or record payment.
    expect((await support.get(`${ADMIN}/${id}`)).status).toBe(200);
    expect((await support.post(`${ADMIN}/${id}/notes`, { body: 'Called back' })).status).toBe(201);
    expect((await setStatus(id, 'confirmed', support)).status).toBe(403);
    expect((await support.post(`${ADMIN}/${id}/cancel`, { reason: 'Because' })).status).toBe(403);
    expect((await support.post(`${ADMIN}/${id}/payment`, { status: 'paid' })).status).toBe(403);
    // A custom role with status rights but without order:cancel cannot cancel.
    const role = await Role.create({
      name: 'Packer',
      slug: 'packer',
      permissions: [P.ORDER_READ, P.ORDER_UPDATE],
    });
    const packer = await signedInAccount(app, { roleId: role._id });
    expect((await setStatus(id, 'confirmed', packer)).status).toBe(200);
    expect((await packer.post(`${ADMIN}/${id}/cancel`, { reason: 'Because' })).status).toBe(403);
    expect((await request(app).get(ADMIN)).status).toBe(401);
    expect(await stockOf(tee._id, 'TEE-1')).toBe(3);
  });
});
