import mongoose from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { Order } from '../../orders/order.model.js';
import { Role } from '../../roles/role.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { bucketStarts } from '../analytics.buckets.js';
import { salesAnalytics, topProducts } from '../analytics.service.js';
import { createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';
import { signedInCustomer } from '../../../../tests/helpers/commerce.js';

// Dashboard analytics (GET /admin/analytics/*). Orders are inserted directly with chosen dates,
// totals and states; placing real orders is covered by the orders tests.

useTestDatabase();
const app = createTestApp();

const oid = () => new mongoose.Types.ObjectId();
let seq = 0;
const PRODUCT_A = oid();
const PRODUCT_B = oid();

/** A minimal valid order document. */
function order({
  placedAt,
  grandTotal = 10_000,
  status = 'pending',
  paymentStatus = 'unpaid',
  paidAt = null,
  currency = 'BDT',
  items = [{ product: PRODUCT_A, quantity: 1, lineTotal: grandTotal }],
}) {
  seq += 1;
  return {
    orderNumber: `ORD-T${seq}`,
    user: oid(),
    customer: { name: `Buyer ${seq}`, email: null },
    items: items.map((i) => ({
      product: i.product,
      variantId: oid(),
      slug: i.product.equals(PRODUCT_A) ? 'product-a' : 'product-b',
      sku: 'SKU-1',
      name: i.product.equals(PRODUCT_A) ? 'Product A' : 'Product B',
      unitPrice: Math.floor(i.lineTotal / i.quantity),
      quantity: i.quantity,
      lineTotal: i.lineTotal,
    })),
    shippingAddress: {
      fullName: 'Buyer',
      phone: '+8801712345678',
      line1: 'Road 1',
      city: 'Dhaka',
      state: 'Dhaka',
      country: 'BD',
    },
    shippingMethod: { methodId: oid(), code: 'standard', name: 'Standard', fee: 0 },
    totals: { currency, subtotal: grandTotal, shippingTotal: 0, grandTotal },
    paymentMethod: 'cod',
    paymentStatus,
    payment: { paidAt },
    status,
    placedAt,
    idempotencyKey: `key-${seq}`,
    requestFingerprint: 'fp',
  };
}

describe('bucketStarts (store time zone UTC+6)', () => {
  // 2026-11-29 20:30 UTC = 2026-11-30 02:30 in Dhaka (a Monday).
  const now = new Date('2026-11-29T20:30:00Z');

  it('daily: 30 local days ending today, each starting at local midnight', () => {
    const starts = bucketStarts('daily', now);
    expect(starts).toHaveLength(30);
    expect(starts.at(-1).toISOString()).toBe('2026-11-29T18:00:00.000Z');
    expect(starts[0].toISOString()).toBe('2026-10-31T18:00:00.000Z');
  });

  it('weekly: 12 weeks starting on Saturday', () => {
    const starts = bucketStarts('weekly', now);
    expect(starts).toHaveLength(12);
    // Saturday 2026-11-28 00:00 in Dhaka.
    expect(starts.at(-1).toISOString()).toBe('2026-11-27T18:00:00.000Z');
    expect(starts.at(-2).toISOString()).toBe('2026-11-20T18:00:00.000Z');
  });

  it('monthly and yearly', () => {
    const months = bucketStarts('monthly', now);
    expect(months).toHaveLength(12);
    expect(months.at(-1).toISOString()).toBe('2026-10-31T18:00:00.000Z');
    expect(months[0].toISOString()).toBe('2025-11-30T18:00:00.000Z');
    const years = bucketStarts('yearly', now);
    expect(years.map((d) => d.toISOString())).toEqual([
      '2021-12-31T18:00:00.000Z',
      '2022-12-31T18:00:00.000Z',
      '2023-12-31T18:00:00.000Z',
      '2024-12-31T18:00:00.000Z',
      '2025-12-31T18:00:00.000Z',
    ]);
  });
});

describe('sales analytics (service)', () => {
  const now = new Date('2026-11-29T12:00:00Z'); // 18:00 in Dhaka

  it('counts placed orders and sales by local day, revenue by payment date, store currency only', async () => {
    await Order.insertMany([
      // Today (local): two orders, one paid today.
      order({ placedAt: new Date('2026-11-29T03:00:00Z'), grandTotal: 10_000 }),
      order({
        placedAt: new Date('2026-11-29T05:00:00Z'),
        grandTotal: 5_000,
        status: 'delivered',
        paymentStatus: 'paid',
        paidAt: new Date('2026-11-29T09:00:00Z'),
      }),
      // 23:30 UTC on the 27th is already the 28th in Dhaka.
      order({ placedAt: new Date('2026-11-27T23:30:00Z'), grandTotal: 2_000 }),
      // Placed earlier, paid today: revenue today, sales on its own day.
      order({
        placedAt: new Date('2026-11-20T10:00:00Z'),
        grandTotal: 7_000,
        status: 'delivered',
        paymentStatus: 'paid',
        paidAt: new Date('2026-11-29T10:00:00Z'),
      }),
      // Cancelled: no orders/sales.
      order({
        placedAt: new Date('2026-11-29T04:00:00Z'),
        grandTotal: 99_000,
        status: 'cancelled',
      }),
      // Another currency: never added up.
      order({
        placedAt: new Date('2026-11-29T04:00:00Z'),
        grandTotal: 1_234,
        currency: 'USD',
        paymentStatus: 'paid',
        paidAt: new Date('2026-11-29T04:00:00Z'),
      }),
      // Paid long ago: all-time revenue only.
      order({
        placedAt: new Date('2024-01-10T10:00:00Z'),
        grandTotal: 40_000,
        status: 'delivered',
        paymentStatus: 'paid',
        paidAt: new Date('2024-01-12T10:00:00Z'),
      }),
    ]);

    const result = await salesAnalytics({ period: 'daily' }, now);
    expect(result).toMatchObject({ period: 'daily', currency: 'BDT', timeZone: 'Asia/Dhaka' });
    expect(result.buckets).toHaveLength(30);
    const day = (iso) => result.buckets.find((b) => b.start === iso);
    expect(day('2026-11-28T18:00:00.000Z')).toEqual({
      start: '2026-11-28T18:00:00.000Z',
      orders: 2,
      sales: 15_000,
      revenue: 12_000,
      paidOrders: 2,
    });
    expect(day('2026-11-27T18:00:00.000Z')).toMatchObject({ orders: 1, sales: 2_000, revenue: 0 });
    expect(day('2026-11-19T18:00:00.000Z')).toMatchObject({ orders: 1, sales: 7_000, revenue: 0 });
    expect(result.totals).toEqual({
      orders: 4,
      sales: 24_000,
      revenue: 12_000,
      paidOrders: 2,
      averageOrderValue: 6_000,
    });
    expect(result.allTime).toEqual({ revenue: 52_000, paidOrders: 3 });
    expect(result.otherCurrencyOrders).toBe(1);

    const yearly = await salesAnalytics({ period: 'yearly' }, now);
    expect(yearly.buckets.map((b) => b.revenue)).toEqual([0, 0, 40_000, 0, 12_000]);
  });

  it('an empty store has zero buckets, not missing ones', async () => {
    const result = await salesAnalytics({ period: 'monthly' }, now);
    expect(result.buckets).toHaveLength(12);
    expect(result.buckets.every((b) => b.orders === 0 && b.revenue === 0)).toBe(true);
    expect(result.totals.averageOrderValue).toBe(0);
    expect(result.allTime).toEqual({ revenue: 0, paidOrders: 0 });
  });

  it('top products: units sold in the period, without cancelled orders', async () => {
    const placedAt = new Date('2026-11-28T10:00:00Z');
    await Order.insertMany([
      order({
        placedAt,
        items: [
          { product: PRODUCT_A, quantity: 2, lineTotal: 4_000 },
          { product: PRODUCT_B, quantity: 1, lineTotal: 9_000 },
        ],
      }),
      order({ placedAt, items: [{ product: PRODUCT_B, quantity: 3, lineTotal: 27_000 }] }),
      order({
        placedAt,
        status: 'cancelled',
        items: [{ product: PRODUCT_A, quantity: 50, lineTotal: 100_000 }],
      }),
      // Outside the 30-day window, inside the 12-month one.
      order({
        placedAt: new Date('2026-09-01T10:00:00Z'),
        items: [{ product: PRODUCT_A, quantity: 9, lineTotal: 18_000 }],
      }),
    ]);
    const result = await topProducts({ period: 'daily', limit: 5 }, now);
    expect(result.items).toEqual([
      expect.objectContaining({
        productId: PRODUCT_B.toString(),
        name: 'Product B',
        quantity: 4,
        sales: 36_000,
        orders: 2,
      }),
      expect.objectContaining({ productId: PRODUCT_A.toString(), quantity: 2, sales: 4_000 }),
    ]);
    const monthly = await topProducts({ period: 'monthly', limit: 1 }, now);
    expect(monthly.items).toHaveLength(1);
    expect(monthly.items[0]).toMatchObject({ productId: PRODUCT_A.toString(), quantity: 11 });
  });
});

describe('GET /admin/analytics/* (routes)', () => {
  beforeEach(seedSystemRoles);

  it('admin reads sales and top products; the query is validated', async () => {
    await Order.create(order({ placedAt: new Date(), grandTotal: 3_000 }));
    const admin = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.ADMIN });

    const sales = await admin.get('/api/v1/admin/analytics/sales?period=weekly');
    expect(sales.status).toBe(200);
    expect(sales.headers['cache-control']).toBe('no-store');
    expect(sales.body.data.sales.buckets).toHaveLength(12);
    expect(sales.body.data.sales.totals).toMatchObject({ orders: 1, sales: 3_000 });

    const daily = await admin.get('/api/v1/admin/analytics/sales');
    expect(daily.body.data.sales.period).toBe('daily');

    const top = await admin.get('/api/v1/admin/analytics/top-products?period=monthly&limit=3');
    expect(top.status).toBe(200);
    expect(top.body.data.topProducts.items).toHaveLength(1);

    for (const url of [
      '/api/v1/admin/analytics/sales?period=hourly',
      '/api/v1/admin/analytics/sales?from=2020-01-01',
      '/api/v1/admin/analytics/top-products?limit=11',
    ]) {
      const res = await admin.get(url);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('needs analytics:read: 401 signed out, 403 for customers and roles without it', async () => {
    expect((await request(app).get('/api/v1/admin/analytics/sales')).status).toBe(401);

    const customer = await signedInCustomer(app);
    expect((await customer.get('/api/v1/admin/analytics/sales')).status).toBe(403);

    for (const roleSlug of [
      SYSTEM_ROLES.ORDER_MANAGER,
      SYSTEM_ROLES.CATALOG_MANAGER,
      SYSTEM_ROLES.SUPPORT,
    ]) {
      const staff = await signedInAccount(app, { roleSlug });
      expect((await staff.get('/api/v1/admin/analytics/sales')).status).toBe(403);
      expect((await staff.get('/api/v1/admin/analytics/top-products')).status).toBe(403);
    }

    // A custom role granted analytics:read may read it.
    const role = await Role.create({
      name: 'Analyst',
      slug: 'analyst',
      permissions: ['analytics:read'],
      isSystem: false,
    });
    const analyst = await signedInAccount(app, { roleId: role._id });
    expect((await analyst.get('/api/v1/admin/analytics/sales')).status).toBe(200);
  });
});
