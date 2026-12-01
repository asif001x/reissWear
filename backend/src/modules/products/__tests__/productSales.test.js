import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { seedPaymentMethods } from '../../payments/paymentMethods.service.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { Order } from '../../orders/order.model.js';
import { Product } from '../product.model.js';
import { recalculateSoldCounts } from '../productSales.service.js';
import {
  newAddress,
  sellableProduct,
  shippingMethod,
  signedInCustomer,
  stockOf,
  testCategory,
} from '../../../../tests/helpers/commerce.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';
import { ORIGIN, createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';

// products.soldCount ("Best selling"): counted when an order is placed, taken off when it is
// cancelled, recalculated by the backfill, and used by GET /products?sort=best-selling.

useTestDatabase();
const app = createTestApp();

let customer;
let manager;
let tee;
let hoodie;
beforeEach(async () => {
  await seedSystemRoles();
  await seedPaymentMethods();
  await shippingMethod();
  customer = await signedInCustomer(app);
  manager = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.ORDER_MANAGER });
  tee = await sellableProduct({
    name: 'Tee',
    variants: [{ sku: 'TEE-1', price: 2500, stock: 20 }],
  });
  hoodie = await sellableProduct({
    name: 'Hoodie',
    variants: [
      { sku: 'HOOD-S', price: 6000, stock: 20, optionValues: { Size: 'S' } },
      { sku: 'HOOD-M', price: 6000, stock: 20, optionValues: { Size: 'M' } },
    ],
  });
});

const soldOf = async (product) => (await Product.findById(product._id).lean()).soldCount;

/** Places a customer order of `lines` ([{ product, sku, quantity, price }]). */
async function placeOrder(lines, { key = randomUUID(), as = customer } = {}) {
  for (const { product, sku, quantity } of lines) {
    expect(
      (await as.post('/api/v1/cart/items', { slug: product.slug, sku, quantity })).status,
    ).toBeLessThan(300);
  }
  const total = lines.reduce((sum, l) => sum + l.price * l.quantity, 0) + 500;
  return as
    .post('/api/v1/orders', {
      address: newAddress(),
      shippingMethod: 'standard',
      expectedTotal: total,
    })
    .set('Idempotency-Key', key);
}

const mixedOrder = () => [
  { product: tee, sku: 'TEE-1', quantity: 3, price: 2500 },
  { product: hoodie, sku: 'HOOD-S', quantity: 1, price: 6000 },
  { product: hoodie, sku: 'HOOD-M', quantity: 2, price: 6000 },
];

describe('soldCount on order placement', () => {
  it('starts at 0 and adds the units of every line (two variants of one product add up)', async () => {
    expect(await soldOf(tee)).toBe(0);
    const res = await placeOrder(mixedOrder());
    expect(res.status).toBe(201);
    expect(await soldOf(tee)).toBe(3);
    expect(await soldOf(hoodie)).toBe(3);
    // Stock moved in the same transaction.
    expect(await stockOf(tee._id, 'TEE-1')).toBe(17);
  });

  it('a retried request (same Idempotency-Key) is not counted again', async () => {
    const key = randomUUID();
    const first = await placeOrder([{ product: tee, sku: 'TEE-1', quantity: 2, price: 2500 }], {
      key,
    });
    expect(first.status).toBe(201);
    const retry = await customer
      .post('/api/v1/orders', {
        address: newAddress(),
        shippingMethod: 'standard',
        expectedTotal: 5500,
      })
      .set('Idempotency-Key', key);
    expect(retry.status).toBe(200);
    expect(retry.body.data.replayed).toBe(true);
    expect(await soldOf(tee)).toBe(2);
    expect(await Order.countDocuments()).toBe(1);
  });

  it('a refused order (price changed) counts nothing', async () => {
    await customer.post('/api/v1/cart/items', { slug: tee.slug, sku: 'TEE-1', quantity: 1 });
    const res = await customer
      .post('/api/v1/orders', {
        address: newAddress(),
        shippingMethod: 'standard',
        expectedTotal: 1,
      })
      .set('Idempotency-Key', randomUUID());
    expect(res.status).toBe(409);
    expect(await soldOf(tee)).toBe(0);
  });

  it('guest orders count too', async () => {
    const res = await request(app)
      .post('/api/v1/orders/guest')
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [{ slug: tee.slug, sku: 'TEE-1', quantity: 4 }],
        address: newAddress({ phone: '+880 1712-345678' }),
        shippingMethod: 'standard',
        expectedTotal: 4 * 2500 + 500,
      });
    expect(res.status).toBe(201);
    expect(await soldOf(tee)).toBe(4);
  });
});

describe('soldCount on cancellation', () => {
  it('a customer cancellation takes the units off once; cancelling again changes nothing', async () => {
    const placed = (await placeOrder(mixedOrder())).body.data.order;
    const cancel = () => customer.post(`/api/v1/orders/${placed.orderNumber}/cancel`, {});
    expect((await cancel()).status).toBe(200);
    expect(await soldOf(tee)).toBe(0);
    expect(await soldOf(hoodie)).toBe(0);
    const again = await cancel();
    expect([again.status, again.body.error.code]).toEqual([409, 'ORDER_NOT_CANCELLABLE']);
    expect(await soldOf(tee)).toBe(0);
  });

  it('parallel cancellations take the units off only once', async () => {
    await placeOrder([{ product: tee, sku: 'TEE-1', quantity: 1, price: 2500 }]);
    const placed = (await placeOrder([{ product: tee, sku: 'TEE-1', quantity: 2, price: 2500 }]))
      .body.data.order;
    expect(await soldOf(tee)).toBe(3);
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        customer.post(`/api/v1/orders/${placed.orderNumber}/cancel`, {}),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409, 409]);
    expect(await soldOf(tee)).toBe(1);
  });

  it('a staff cancellation of a confirmed order counts it off; never below 0', async () => {
    const placed = (await placeOrder([{ product: tee, sku: 'TEE-1', quantity: 2, price: 2500 }]))
      .body.data.order;
    const id = (await Order.findOne({ orderNumber: placed.orderNumber }))._id.toString();
    expect(
      (await manager.post(`/api/v1/admin/orders/${id}/status`, { status: 'confirmed' })).status,
    ).toBe(200);
    // A count that is already lower than the order (e.g. before the backfill ran) stops at 0.
    await Product.updateOne({ _id: tee._id }, { $set: { soldCount: 1 } });
    const res = await manager.post(`/api/v1/admin/orders/${id}/cancel`, { reason: 'Fraud' });
    expect(res.status).toBe(200);
    expect(await soldOf(tee)).toBe(0);
    // A product without the field at all (created before soldCount existed) also stays at 0.
    const order2 = (await placeOrder([{ product: tee, sku: 'TEE-1', quantity: 1, price: 2500 }]))
      .body.data.order;
    await Product.collection.updateOne({ _id: tee._id }, { $unset: { soldCount: '' } });
    expect((await customer.post(`/api/v1/orders/${order2.orderNumber}/cancel`, {})).status).toBe(
      200,
    );
    expect(await soldOf(tee)).toBe(0);
  });
});

describe('backfill (recalculateSoldCounts)', () => {
  it('recalculates from orders that are not cancelled, by units; dry run first; repeatable', async () => {
    await placeOrder(mixedOrder()); // tee 3, hoodie 3
    const cancelled = (await placeOrder([{ product: tee, sku: 'TEE-1', quantity: 5, price: 2500 }]))
      .body.data.order;
    await customer.post(`/api/v1/orders/${cancelled.orderNumber}/cancel`, {});
    const unsold = await sellableProduct({
      name: 'Scarf',
      variants: [{ sku: 'SCARF-1', price: 1500, stock: 5 }],
    });
    // Counts as they were before this feature: missing or wrong.
    await Product.collection.updateMany({}, { $unset: { soldCount: '' } });
    await Product.collection.updateOne({ _id: unsold._id }, { $set: { soldCount: 9 } });

    const dry = await recalculateSoldCounts();
    expect(dry.products).toBe(3);
    expect(dry.changes.map((c) => [c.name, c.before, c.after]).sort()).toEqual([
      ['Hoodie', null, 3],
      ['Scarf', 9, 0],
      ['Tee', null, 3],
    ]);
    expect((await Product.findById(tee._id).lean()).soldCount).toBeUndefined();

    const applied = await recalculateSoldCounts({ apply: true });
    expect(applied.changes).toHaveLength(3);
    expect(await soldOf(tee)).toBe(3);
    expect(await soldOf(hoodie)).toBe(3);
    expect(await soldOf(unsold)).toBe(0);

    // Running it again changes nothing.
    expect((await recalculateSoldCounts({ apply: true })).changes).toEqual([]);
    expect(await soldOf(tee)).toBe(3);
  });
});

describe('GET /products?sort=best-selling', () => {
  const slugs = (res) => res.body.data.map((p) => p.slug);
  const api = (path) => request(app).get(`/api/v1${path}`);

  it('orders by units sold, ties newest first; paginates, filters and keeps the other sorts', async () => {
    const other = await testCategory('Home');
    const lamp = await sellableProduct({
      name: 'Lamp',
      category: other,
      variants: [{ sku: 'LAMP-1', price: 4000, stock: 5 }],
      publishedAt: new Date(Date.now() + 60_000),
    });
    await Product.updateOne({ _id: tee._id }, { $set: { soldCount: 2 } });
    await Product.updateOne({ _id: hoodie._id }, { $set: { soldCount: 7 } });
    // lamp: 0 sold, newest. Equal counts would follow `newest`.
    expect(slugs(await api('/products?sort=best-selling'))).toEqual([
      hoodie.slug,
      tee.slug,
      lamp.slug,
    ]);
    const page2 = await api('/products?sort=best-selling&limit=2&page=2');
    expect(slugs(page2)).toEqual([lamp.slug]);
    expect(page2.body.meta).toMatchObject({ page: 2, limit: 2, total: 3 });
    expect(slugs(await api(`/products?sort=best-selling&category=${other.slug}`))).toEqual([
      lamp.slug,
    ]);
    // Only products that have sold (the home page "Best sellers").
    expect(slugs(await api('/products?sort=best-selling&sold=true'))).toEqual([
      hoodie.slug,
      tee.slug,
    ]);
    expect((await api('/products?sold=false')).status).toBe(400);
    expect((await api('/products?sort=best_selling')).status).toBe(400);
    for (const sort of ['featured', 'newest', 'price', '-price', 'name']) {
      expect((await api(`/products?sort=${sort}`)).status).toBe(200);
    }
    // The count is not published on product cards.
    expect((await api('/products?sort=best-selling')).body.data[0].soldCount).toBeUndefined();
  });

  it('admins see the units sold on the product', async () => {
    await placeOrder([{ product: tee, sku: 'TEE-1', quantity: 2, price: 2500 }]);
    const admin = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.ADMIN });
    const res = await admin.get(`/api/v1/admin/products/${tee._id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.product.soldCount).toBe(2);
  });
});
