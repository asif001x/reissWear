import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ORDER_NUMBER_PATTERN } from '@shop/shared/constants/commerce';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { AuditLog } from '../../audit/auditLog.model.js';
import { Cart } from '../../cart/cart.model.js';
import { InventoryMovement } from '../../inventory/inventoryMovement.model.js';
import { Order } from '../../orders/order.model.js';
import { Product } from '../../products/product.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { ShippingMethod } from '../../shipping/shippingMethod.model.js';
import { User } from '../../users/user.model.js';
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

let customer;
let tee;
let hoodie;
beforeEach(async () => {
  customer = await signedInCustomer(app);
  tee = await sellableProduct({
    name: 'Organic Tee',
    variants: [{ sku: 'TEE-1', price: 2500, stock: 5 }],
  });
  hoodie = await sellableProduct({
    name: 'Hoodie',
    variants: [{ sku: 'H-S', price: 6000, stock: 3, optionValues: { Size: 'S', Color: 'Red' } }],
  });
  await shippingMethod();
  await shippingMethod({
    code: 'express',
    name: 'Express',
    fee: 1500,
    sortOrder: 1,
    estimatedDaysMin: 1,
    estimatedDaysMax: 1,
  });
  await shippingMethod({
    code: 'uk-only',
    name: 'UK courier',
    fee: 300,
    countries: ['GB'],
    sortOrder: 2,
  });
});
afterEach(() => vi.restoreAllMocks());

const fill = async (
  as = customer,
  lines = [
    [tee, 'TEE-1', 2],
    [hoodie, 'H-S', 1],
  ],
) => {
  for (const [product, sku, quantity] of lines) {
    const res = await as.post('/api/v1/cart/items', { slug: product.slug, sku, quantity });
    expect(res.status).toBe(200);
  }
};
const quote = (body, as = customer) => as.post('/api/v1/checkout/quote', body);
const order = (body, { key = randomUUID(), as = customer } = {}) =>
  as.post('/api/v1/orders', body).set('Idempotency-Key', key);
const orderBody = (extra = {}) => ({
  address: newAddress({ country: 'US', state: 'NY', city: 'New York', postalCode: '10001' }),
  shippingMethod: 'standard',
  expectedTotal: 11500, // 2 × 2500 + 6000 + 500 shipping
  ...extra,
});

describe('quote', () => {
  it('needs a signed-in customer', async () => {
    expect((await request(app).post('/api/v1/checkout/quote').send({})).status).toBe(401);
    await seedSystemRoles();
    const staff = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPER_ADMIN });
    expect((await quote({}, staff)).status).toBe(403);
  });

  it('calculates every total on the server and lists the methods for the address', async () => {
    await fill();
    const res = await quote({ address: newAddress(), shippingMethod: 'uk-only' });
    expect(res.status).toBe(200);
    const q = res.body.data.quote;
    expect(q.items.map((i) => [i.sku, i.quantity, i.unitPrice, i.lineTotal])).toEqual([
      ['TEE-1', 2, 2500, 5000],
      ['H-S', 1, 6000, 6000],
    ]);
    expect(q.shippingMethods.map((m) => [m.code, m.fee])).toEqual([
      ['standard', 500],
      ['express', 1500],
      ['uk-only', 300],
    ]);
    expect(q.totals).toEqual({
      currency: 'BDT',
      subtotal: 11000,
      discountTotal: 0,
      taxTotal: 0,
      shippingTotal: 300,
      grandTotal: 11300,
    });
    expect(q).toMatchObject({ canPlaceOrder: true, issues: [] });

    // A country-limited method is not offered elsewhere.
    const us = (await quote({ address: newAddress({ country: 'US' }), shippingMethod: 'uk-only' }))
      .body.data.quote;
    expect(us.shippingMethods.map((m) => m.code)).toEqual(['standard', 'express']);
    expect(us.issues.map((i) => i.code)).toEqual(['shipping_method_unavailable']);
    expect(us.canPlaceOrder).toBe(false);
  });

  it('applies free shipping over the threshold and reports what is missing', async () => {
    await ShippingMethod.updateOne({ code: 'standard' }, { freeOverAmount: 10000 });
    await fill();
    const q = (await quote({ address: newAddress(), shippingMethod: 'standard' })).body.data.quote;
    expect(q.totals).toMatchObject({ shippingTotal: 0, grandTotal: 11000 });

    const partial = (await quote({})).body.data.quote;
    expect(partial.issues.map((i) => i.code)).toEqual(['address_required']);
    expect(partial.totals.grandTotal).toBeNull();
    await customer.delete('/api/v1/cart');
    const empty = (await quote({ address: newAddress(), shippingMethod: 'standard' })).body.data
      .quote;
    expect(empty.issues.map((i) => i.code)).toEqual(['cart_empty']);
  });

  it('uses only the customer’s own saved addresses', async () => {
    await fill();
    const saved = (await customer.post('/api/v1/account/addresses', newAddress())).body.data
      .address;
    const q = (await quote({ address: { addressId: saved.id }, shippingMethod: 'standard' })).body
      .data.quote;
    expect(q.address).toMatchObject({ fullName: 'Ada Lovelace', country: 'GB', area: null });
    const other = await signedInCustomer(app);
    expect((await quote({ address: { addressId: saved.id } }, other)).status).toBe(404);
  });

  it('rejects client-sent prices, totals or fees', async () => {
    for (const body of [
      { address: newAddress(), shippingMethod: 'standard', total: 1 },
      { address: { ...newAddress(), shippingFee: 0 } },
      { address: newAddress(), shippingMethod: { $ne: null } },
    ]) {
      expect((await quote(body)).status, JSON.stringify(body)).toBe(400);
    }
  });
});

describe('placing an order', () => {
  it('creates the order snapshot, deducts stock with movements, empties the cart and audits', async () => {
    await fill();
    const res = await order(
      orderBody({ customerNote: 'Gift', deliveryInstructions: 'Leave at door', saveAddress: true }),
    );
    expect(res.status).toBe(201);
    const placed = res.body.data.order;
    expect(placed.orderNumber).toMatch(ORDER_NUMBER_PATTERN);
    expect(placed).toMatchObject({
      status: 'pending',
      paymentStatus: 'unpaid',
      paymentMethod: 'cod',
      customerNote: 'Gift',
      deliveryInstructions: 'Leave at door',
      itemCount: 3,
      shippingMethod: { code: 'standard', name: 'Standard delivery', fee: 500 },
      totals: {
        subtotal: 11000,
        discountTotal: 0,
        taxTotal: 0,
        shippingTotal: 500,
        grandTotal: 11500,
        currency: 'BDT',
      },
      shippingAddress: { fullName: 'Ada Lovelace', city: 'New York', country: 'US', line2: null },
      canCancel: true,
    });
    expect(placed.items[1]).toMatchObject({
      sku: 'H-S',
      name: 'Hoodie',
      variantLabel: 'S / Red',
      unitPrice: 6000,
      quantity: 1,
      lineTotal: 6000,
    });
    expect(placed.statusHistory).toEqual([
      expect.objectContaining({ from: null, to: 'pending', by: 'customer' }),
    ]);
    expect(JSON.stringify(placed)).not.toMatch(
      /"_id"|idempotency|Fingerprint|internalNotes|variantId|"user"/,
    );

    expect(await stockOf(tee._id, 'TEE-1')).toBe(3);
    expect(await stockOf(hoodie._id, 'H-S')).toBe(2);
    expect((await Product.findById(tee._id)).totalStock).toBe(3);
    const stored = await Order.findOne({ orderNumber: placed.orderNumber }).lean();
    const movements = await InventoryMovement.find({ 'reference.id': stored._id }).lean();
    expect(movements.map((m) => [m.sku, m.delta, m.stockAfter, m.reason])).toEqual([
      ['TEE-1', -2, 3, 'sale'],
      ['H-S', -1, 2, 'sale'],
    ]);
    expect((await Cart.findOne({ user: customer.userId })).items).toHaveLength(0);
    const audit = await AuditLog.find({ action: 'order.placed' }).lean();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actorType: 'customer', targetType: 'order' });
    expect(audit[0].metadata).toMatchObject({ orderNumber: placed.orderNumber, grandTotal: 11500 });
    expect(JSON.stringify(audit[0].metadata)).not.toMatch(/Ada|Analytical|555/);
    // "Save this address" added it to the address book.
    expect((await User.findById(customer.userId)).addresses).toHaveLength(1);
  });

  it('keeps the snapshot when the catalogue, shipping method or address book change later', async () => {
    await fill();
    const saved = (await customer.post('/api/v1/account/addresses', newAddress())).body.data
      .address;
    const placed = (
      await order(orderBody({ address: { addressId: saved.id }, expectedTotal: 11500 }))
    ).body.data.order;
    await Product.updateOne(
      { _id: tee._id, 'variants.sku': 'TEE-1' },
      { $set: { name: 'Renamed', 'variants.$.price': 9999 } },
    );
    await ShippingMethod.updateOne({ code: 'standard' }, { fee: 4000, name: 'Changed' });
    await customer.patch(`/api/v1/account/addresses/${saved.id}`, { city: 'Paris', country: 'FR' });
    const again = (await customer.get(`/api/v1/orders/${placed.orderNumber}`)).body.data.order;
    expect(again.items[0]).toMatchObject({ name: 'Organic Tee', unitPrice: 2500 });
    expect(again.shippingMethod).toMatchObject({ name: 'Standard delivery', fee: 500 });
    expect(again.shippingAddress).toMatchObject({ city: 'London', country: 'GB' });
    expect(again.totals.grandTotal).toBe(11500);
  });

  it('needs an Idempotency-Key and refuses client-set totals, statuses and payment', async () => {
    await fill();
    const noKey = await customer.post('/api/v1/orders', orderBody());
    expect(noKey.status).toBe(400);
    for (const extra of [
      { status: 'delivered' },
      { paymentStatus: 'paid' },
      { totals: { grandTotal: 1 } },
      { items: [] },
    ]) {
      expect((await order(orderBody(extra))).status, JSON.stringify(extra)).toBe(400);
    }
    // A lower "expected" total is a check, never a price: the order is refused.
    const cheap = await order(orderBody({ expectedTotal: 100 }));
    expect(cheap.status).toBe(409);
    expect(cheap.body.error.code).toBe('PRICE_CHANGED');
    expect(cheap.body.error.details[0].grandTotal).toBe(11500);
    expect(await Order.countDocuments()).toBe(0);
    expect(await stockOf(tee._id, 'TEE-1')).toBe(5);
  });

  it('refuses an empty cart, unavailable items, stock shortfalls, price changes and bad shipping', async () => {
    const empty = await order(orderBody());
    expect([empty.status, empty.body.error.code]).toEqual([409, 'CART_EMPTY']);

    await fill();
    const wrongMethod = await order(
      orderBody({ address: newAddress({ country: 'US' }), shippingMethod: 'uk-only' }),
    );
    expect([wrongMethod.status, wrongMethod.body.error.code]).toEqual([
      409,
      'SHIPPING_METHOD_UNAVAILABLE',
    ]);
    const unknownMethod = await order(orderBody({ shippingMethod: 'teleport' }));
    expect(unknownMethod.body.error.code).toBe('SHIPPING_METHOD_UNAVAILABLE');
    await ShippingMethod.updateOne({ code: 'standard' }, { status: 'inactive' });
    expect((await order(orderBody())).body.error.code).toBe('SHIPPING_METHOD_UNAVAILABLE');
    await ShippingMethod.updateOne({ code: 'standard' }, { status: 'active' });

    await Product.updateOne(
      { _id: tee._id, 'variants.sku': 'TEE-1' },
      { $set: { 'variants.$.price': 2600 } },
    );
    const changed = await order(orderBody());
    expect([changed.status, changed.body.error.code]).toEqual([409, 'CART_NEEDS_REVIEW']);
    await customer.post('/api/v1/cart/revalidate');
    // Reviewed: the old expected total no longer matches.
    expect((await order(orderBody())).body.error.code).toBe('PRICE_CHANGED');

    await Product.updateOne(
      { _id: tee._id, 'variants.sku': 'TEE-1' },
      { $set: { 'variants.$.stock': 1 } },
    );
    const short = await order(orderBody({ expectedTotal: 11700 }));
    expect([short.status, short.body.error.code]).toEqual([409, 'INSUFFICIENT_STOCK']);
    expect(short.body.error.details[0]).toMatchObject({
      path: 'cart.TEE-1',
      code: 'insufficient_stock',
    });

    await Product.updateOne({ _id: hoodie._id }, { $set: { status: 'archived' } });
    expect((await order(orderBody({ expectedTotal: 11700 }))).body.error.code).toBe(
      'PRODUCT_UNAVAILABLE',
    );
    expect(await Order.countDocuments()).toBe(0);
    expect(await InventoryMovement.countDocuments({ reason: 'sale' })).toBe(0);
  });

  it('a retry with the same key returns the first order without side effects', async () => {
    await fill();
    const key = randomUUID();
    const first = await order(orderBody(), { key });
    expect(first.status).toBe(201);
    const second = await order(orderBody(), { key });
    expect(second.status).toBe(200);
    expect(second.body.data).toMatchObject({
      replayed: true,
      order: { orderNumber: first.body.data.order.orderNumber },
    });
    expect(await Order.countDocuments()).toBe(1);
    expect(await InventoryMovement.countDocuments({ reason: 'sale' })).toBe(2);
    expect(await AuditLog.countDocuments({ action: 'order.placed' })).toBe(1);
    expect(await stockOf(tee._id, 'TEE-1')).toBe(3);
    // The same key for a different request is refused.
    const reused = await order(orderBody({ customerNote: 'changed' }), { key });
    expect([reused.status, reused.body.error.code]).toEqual([409, 'IDEMPOTENCY_CONFLICT']);
    // A new key after the cart was emptied is a new attempt: nothing left to order.
    expect((await order(orderBody())).body.error.code).toBe('CART_EMPTY');
    // Keys are per customer: another customer may use the same value.
    const other = await signedInCustomer(app);
    await fill(other, [[tee, 'TEE-1', 1]]);
    expect((await order(orderBody({ expectedTotal: 3000 }), { key, as: other })).status).toBe(201);
  });

  it('concurrent submissions with one key create one order and deduct stock once', async () => {
    await fill();
    const key = randomUUID();
    const results = await Promise.all(Array.from({ length: 4 }, () => order(orderBody(), { key })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 200, 201]);
    expect(new Set(results.map((r) => r.body.data.order.orderNumber)).size).toBe(1);
    expect(await Order.countDocuments()).toBe(1);
    expect(await InventoryMovement.countDocuments({ reason: 'sale' })).toBe(2);
    expect(await stockOf(tee._id, 'TEE-1')).toBe(3);
  });

  it('parallel orders for the last units never oversell', async () => {
    const last = await sellableProduct({
      name: 'Last Lamp',
      variants: [{ sku: 'LAMP', price: 4000, stock: 2 }],
    });
    const buyers = await Promise.all(Array.from({ length: 5 }, () => signedInCustomer(app)));
    for (const buyer of buyers) await fill(buyer, [[last, 'LAMP', 1]]);
    const results = await Promise.all(
      buyers.map((as) => order(orderBody({ expectedTotal: 4500 }), { as })),
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 201, 409, 409, 409]);
    expect(
      results
        .filter((r) => r.status === 409)
        .every((r) => r.body.error.code === 'INSUFFICIENT_STOCK'),
    ).toBe(true);
    expect(await stockOf(last._id, 'LAMP')).toBe(0);
    expect(await InventoryMovement.countDocuments({ sku: 'LAMP', reason: 'sale' })).toBe(2);
    expect(await Order.countDocuments()).toBe(2);
  });

  it('a failure while writing the order rolls everything back', async () => {
    await fill();
    vi.spyOn(Order, 'create').mockRejectedValueOnce(new Error('disk on fire'));
    const res = await order(orderBody());
    expect(res.status).toBe(500);
    expect(await stockOf(tee._id, 'TEE-1')).toBe(5);
    expect(await stockOf(hoodie._id, 'H-S')).toBe(3);
    expect(await InventoryMovement.countDocuments()).toBe(0);
    expect(await Order.countDocuments()).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'order.placed' })).toBe(0);
    expect((await Cart.findOne({ user: customer.userId })).items).toHaveLength(2);
    // The customer can simply try again.
    expect((await order(orderBody())).status).toBe(201);
  });
});
