import {
  ANALYTICS_WEEK_START,
  STORE_TIME_ZONE,
  STORE_UTC_OFFSET,
} from '@shop/shared/constants/analytics';
import { ORDER_STATUSES, PAYMENT_STATUSES, STORE_CURRENCY } from '@shop/shared/constants/commerce';
import mongoose from 'mongoose';
import { Order } from '../orders/order.model.js';
import { TRUNC_UNIT, bucketStarts } from './analytics.buckets.js';

/**
 * Sales analytics for the admin dashboard (`analytics:read`), computed from `orders` with
 * aggregation pipelines. Definitions (docs/API_DOCUMENTATION.md, admin analytics):
 * - orders / sales: orders PLACED in the bucket that are not cancelled; sales = their grand
 *   totals (what customers ordered, paid or not).
 * - revenue: grand totals of PAID orders (COD cash recorded or a manual payment verified),
 *   dated by when the payment was recorded. Refunds do not exist yet, so nothing is deducted.
 * Only orders in the store currency are added up; amounts in other currencies (orders placed
 * while the store used USD) are never mixed in, they are counted in `otherCurrencyOrders`.
 */

const inStoreCurrency = { 'totals.currency': STORE_CURRENCY };
const notCancelled = { status: { $ne: ORDER_STATUSES.CANCELLED } };
const paid = { paymentStatus: PAYMENT_STATUSES.PAID, 'payment.paidAt': { $ne: null } };

const truncate = (period, field) => ({
  $dateTrunc: {
    date: field,
    unit: TRUNC_UNIT[period],
    timezone: STORE_UTC_OFFSET,
    ...(TRUNC_UNIT[period] === 'week' && { startOfWeek: ANALYTICS_WEEK_START }),
  },
});

/** GET /admin/analytics/sales */
export async function salesAnalytics({ period }, now = new Date()) {
  const starts = bucketStarts(period, now);
  const from = starts[0];

  const [placed, revenue, allTime, otherCurrency] = await Promise.all([
    Order.aggregate([
      { $match: { placedAt: { $gte: from, $lte: now }, ...notCancelled, ...inStoreCurrency } },
      {
        $group: {
          _id: truncate(period, '$placedAt'),
          orders: { $sum: 1 },
          sales: { $sum: '$totals.grandTotal' },
        },
      },
    ]),
    Order.aggregate([
      { $match: { ...paid, ...inStoreCurrency, 'payment.paidAt': { $gte: from, $lte: now } } },
      {
        $group: {
          _id: truncate(period, '$payment.paidAt'),
          revenue: { $sum: '$totals.grandTotal' },
          paidOrders: { $sum: 1 },
        },
      },
    ]),
    Order.aggregate([
      { $match: { ...paid, ...inStoreCurrency } },
      { $group: { _id: null, revenue: { $sum: '$totals.grandTotal' }, paidOrders: { $sum: 1 } } },
    ]),
    // A constant operator, not client input (sanitizeFilter would strip it otherwise).
    Order.countDocuments({ 'totals.currency': mongoose.trusted({ $ne: STORE_CURRENCY }) }),
  ]);

  const byStart = (rows) => new Map(rows.map((r) => [new Date(r._id).getTime(), r]));
  const placedBy = byStart(placed);
  const revenueBy = byStart(revenue);
  const buckets = starts.map((start) => {
    const p = placedBy.get(start.getTime());
    const r = revenueBy.get(start.getTime());
    return {
      start: start.toISOString(),
      orders: p?.orders ?? 0,
      sales: p?.sales ?? 0,
      revenue: r?.revenue ?? 0,
      paidOrders: r?.paidOrders ?? 0,
    };
  });
  const sum = (key) => buckets.reduce((total, b) => total + b[key], 0);
  const orders = sum('orders');
  const sales = sum('sales');

  return {
    period,
    from: from.toISOString(),
    to: now.toISOString(),
    timeZone: STORE_TIME_ZONE,
    currency: STORE_CURRENCY,
    buckets,
    totals: {
      orders,
      sales,
      revenue: sum('revenue'),
      paidOrders: sum('paidOrders'),
      // Integer minor units, rounded down.
      averageOrderValue: orders ? Math.floor(sales / orders) : 0,
    },
    allTime: { revenue: allTime[0]?.revenue ?? 0, paidOrders: allTime[0]?.paidOrders ?? 0 },
    otherCurrencyOrders: otherCurrency,
  };
}

/**
 * GET /admin/analytics/top-products: most units sold in the period (orders placed in it, not
 * cancelled, store currency). Name and image are the order snapshot of the latest sale, so a
 * product that was renamed or deleted since still shows what was sold.
 */
export async function topProducts({ period, limit }, now = new Date()) {
  const from = bucketStarts(period, now)[0];
  const rows = await Order.aggregate([
    { $match: { placedAt: { $gte: from, $lte: now }, ...notCancelled, ...inStoreCurrency } },
    { $sort: { placedAt: -1 } },
    { $unwind: '$items' },
    {
      $group: {
        _id: '$items.product',
        name: { $first: '$items.name' },
        slug: { $first: '$items.slug' },
        image: { $first: '$items.image' },
        quantity: { $sum: '$items.quantity' },
        sales: { $sum: '$items.lineTotal' },
        orderIds: { $addToSet: '$_id' },
      },
    },
    { $sort: { quantity: -1, sales: -1, _id: 1 } },
    { $limit: limit },
  ]);
  return {
    period,
    from: from.toISOString(),
    to: now.toISOString(),
    currency: STORE_CURRENCY,
    items: rows.map((r) => ({
      productId: r._id.toString(),
      name: r.name,
      slug: r.slug,
      image: r.image?.url ? { url: r.image.url, alt: r.image.alt ?? '' } : null,
      quantity: r.quantity,
      sales: r.sales,
      orders: r.orderIds.length,
    })),
  };
}
