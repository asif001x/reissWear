import mongoose from 'mongoose';
import { ORDER_STATUSES } from '@shop/shared/constants/commerce';
import { inTransaction } from '../../lib/transaction.js';
import { Order } from '../orders/order.model.js';
import { Product } from './product.model.js';

/**
 * `products.soldCount`: units sold in orders that are not cancelled (docs/DATABASE_SCHEMA.md).
 * Changed only here, always inside the transaction that places or cancels the order, so the
 * count and the order status can never disagree. A retried placement (same Idempotency-Key)
 * never reaches `addSales`, and an order can be cancelled only once (the cancel transaction
 * moves it out of its status with a conditional update), so nothing is counted twice.
 */

/** Order lines → total units per product (one order may hold several variants of a product). */
function unitsByProduct(lines) {
  const totals = new Map();
  for (const { product, quantity } of lines) {
    const id = String(product?._id ?? product);
    totals.set(id, (totals.get(id) ?? 0) + quantity);
  }
  return totals;
}

/** A placed order: adds each product's units to its `soldCount` (in the order transaction). */
export async function addSales(lines, session) {
  for (const [id, units] of unitsByProduct(lines)) {
    await Product.updateOne({ _id: id }, { $inc: { soldCount: units } }, { session });
  }
}

/**
 * A cancelled order: takes each product's units off its `soldCount`, never below 0 (a count
 * that is already lower, e.g. before the backfill ran, becomes 0). A product deleted since the
 * order was placed is skipped.
 */
export async function removeSales(lines, session) {
  for (const [id, units] of unitsByProduct(lines)) {
    const lowered = await Product.updateOne(
      { _id: id, soldCount: mongoose.trusted({ $gte: units }) },
      { $inc: { soldCount: -units } },
      { session },
    );
    if (lowered.matchedCount === 0) {
      await Product.updateOne(
        { _id: id, soldCount: mongoose.trusted({ $not: { $gte: units } }) },
        { $set: { soldCount: 0 } },
        { session },
      );
    }
  }
}

/**
 * Recalculates every product's `soldCount` from the orders: the units of each line in orders
 * that are not cancelled (any other status counts, paid or not). Products without such orders
 * get 0. Safe to run any number of times: it sets the totals, it never adds to them. Reads and
 * writes run in one transaction, so an order placed or cancelled meanwhile either commits first
 * (and is included) or conflicts and is retried.
 * @returns {Promise<{ products: number, changes: { id, name, before, after }[] }>}
 */
export function recalculateSoldCounts({ apply = false } = {}) {
  return inTransaction(async (session) => {
    const rows = await Order.aggregate([
      { $match: { status: { $ne: ORDER_STATUSES.CANCELLED } } },
      { $unwind: '$items' },
      { $group: { _id: '$items.product', units: { $sum: '$items.quantity' } } },
    ]).session(session);
    const sold = new Map(rows.map((r) => [String(r._id), r.units]));
    const products = await Product.find({}, { name: 1, soldCount: 1 }).session(session).lean();
    const changes = products
      .map((p) => ({
        id: String(p._id),
        name: p.name,
        before: p.soldCount ?? null,
        after: sold.get(String(p._id)) ?? 0,
      }))
      .filter((c) => c.before !== c.after);
    if (apply && changes.length) {
      await Product.bulkWrite(
        changes.map((c) => ({
          updateOne: { filter: { _id: c.id }, update: { $set: { soldCount: c.after } } },
        })),
        { session },
      );
    }
    return { products: products.length, changes };
  });
}
