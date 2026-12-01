import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import { AUDIT_ACTIONS } from '@shop/shared/constants/audit';
import {
  CATALOGUE_LIMITS,
  MANUAL_ADJUSTMENT_REASONS,
  stockStatus,
} from '@shop/shared/constants/catalogue';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ApiError } from '../../lib/ApiError.js';
import { escapeRegex } from '../../lib/escapeRegex.js';
import { paginationMeta } from '../../lib/pagination.js';
import { inTransaction } from '../../lib/transaction.js';
import * as audit from '../audit/audit.service.js';
import { Product } from '../products/product.model.js';
import { productNotFound, productTarget } from '../products/products.service.js';
import { User } from '../users/user.model.js';
import { InventoryMovement, MOVEMENT_REFERENCE_TYPES } from './inventoryMovement.model.js';

/**
 * Inventory (Phase 3, ADR-005: stock lives on variants). A stock change is one transaction:
 * a conditional atomic `$inc` (the filter refuses to go below zero, docs/DATABASE_SCHEMA.md
 * §7), one `inventoryMovements` row and one audit entry. Concurrent adjustments of the same
 * variant conflict and are retried by the transaction, so each sees the other's result.
 * The `Idempotency-Key` makes a retried request (double click, network retry) return the first
 * result instead of changing stock twice.
 */

const { ObjectId } = mongoose.Types;

const variantNotFound = () => ApiError.notFound(ERROR_CODES.VARIANT_NOT_FOUND, 'Variant not found');

const fieldError = (field, message) =>
  ApiError.badRequest(ERROR_CODES.VALIDATION_ERROR, message, [{ path: `body.${field}`, message }]);

/** Identifies what was asked under one Idempotency-Key (and by whom). */
const fingerprint = (actor, body) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        actor.id,
        body.productId,
        body.variantId,
        body.delta ?? null,
        body.setTo ?? null,
        body.reason,
        body.note ?? '',
      ]),
    )
    .digest('hex');

export const toPublicMovement = (m, { actors = {}, products = {} } = {}) => {
  const actor = m.actor ? actors[m.actor.toString()] : null;
  const product = products[m.product.toString()];
  return {
    id: m._id.toString(),
    productId: m.product.toString(),
    productName: product?.name ?? null,
    variantId: m.variantId.toString(),
    sku: m.sku,
    delta: m.delta,
    stockBefore: m.stockAfter - m.delta,
    stockAfter: m.stockAfter,
    reason: m.reason,
    reference: { type: m.reference?.type ?? null, id: m.reference?.id?.toString() ?? null },
    note: m.note ?? '',
    actor: m.actor
      ? { id: m.actor.toString(), name: actor?.name ?? null, email: actor?.email ?? null }
      : null,
    createdAt: m.createdAt,
  };
};

function replay(movement, expected) {
  if (movement.requestFingerprint !== expected) {
    throw ApiError.conflict(
      ERROR_CODES.IDEMPOTENCY_CONFLICT,
      'This Idempotency-Key was already used for a different adjustment',
    );
  }
  return movement;
}

/**
 * POST /admin/inventory/adjust. `delta` adds or removes units; `setTo` records a count (the
 * difference is applied). Returns `{ movement, variant, replayed }`.
 */
export async function adjustStock(actor, body, idempotencyKey, context = null) {
  const expected = fingerprint(actor, body);
  const done = async (movement, replayed) => {
    const product = await Product.findById(movement.product, { variants: 1 }).lean();
    const variant = product?.variants.find((v) => v._id.equals(movement.variantId));
    return {
      movement: toPublicMovement(movement),
      variant: variant && {
        id: variant._id.toString(),
        sku: variant.sku,
        stock: variant.stock,
        stockStatus: stockStatus(variant.stock, variant.lowStockThreshold),
      },
      replayed,
    };
  };

  const earlier = await InventoryMovement.findOne({ idempotencyKey });
  if (earlier) return done(replay(earlier, expected), true);

  try {
    const movement = await inTransaction(async (session) => {
      const product = await Product.findOne(
        { _id: body.productId, deletedAt: null },
        { slug: 1, variants: 1 },
      ).session(session);
      if (!product) throw productNotFound();
      const variant = product.variants.id(body.variantId);
      if (!variant) throw variantNotFound();

      const stockBefore = variant.stock;
      const delta = body.delta ?? body.setTo - stockBefore;
      if (delta === 0) {
        throw fieldError('setTo', `The stock is already ${stockBefore}: nothing to change`);
      }
      const direction = MANUAL_ADJUSTMENT_REASONS[body.reason];
      if ((direction === 'in' && delta < 0) || (direction === 'out' && delta > 0)) {
        throw fieldError(
          'reason',
          direction === 'in'
            ? 'This reason only adds stock. Use "Count correction" to lower it.'
            : 'This reason only removes stock. Use "Count correction" to raise it.',
        );
      }
      if (stockBefore + delta < 0) {
        throw ApiError.conflict(
          ERROR_CODES.INSUFFICIENT_STOCK,
          `Only ${stockBefore} in stock: cannot remove ${-delta}`,
          { stock: stockBefore },
        );
      }
      if (stockBefore + delta > CATALOGUE_LIMITS.MAX_STOCK) {
        throw fieldError('delta', `Stock cannot exceed ${CATALOGUE_LIMITS.MAX_STOCK}`);
      }

      // The filter is the real guard: the update only applies while enough stock remains.
      const updated = await Product.findOneAndUpdate(
        {
          _id: product._id,
          variants: mongoose.trusted({
            $elemMatch: { _id: variant._id, stock: { $gte: Math.max(0, -delta) } },
          }),
        },
        {
          $inc: { 'variants.$.stock': delta, totalStock: delta },
          $set: { 'variants.$.updatedAt': new Date(), updatedBy: actor.id },
        },
        {
          session,
          returnDocument: 'after',
          projection: { 'variants._id': 1, 'variants.stock': 1 },
        },
      );
      if (!updated) {
        throw ApiError.conflict(
          ERROR_CODES.INSUFFICIENT_STOCK,
          'Not enough stock for this change. Reload and try again.',
        );
      }
      const stockAfter = updated.variants.find((v) => v._id.equals(variant._id)).stock;

      const [movement] = await InventoryMovement.create(
        [
          {
            product: product._id,
            variantId: variant._id,
            sku: variant.sku,
            delta,
            stockAfter,
            reason: body.reason,
            reference: { type: MOVEMENT_REFERENCE_TYPES.MANUAL, id: null },
            actor: actor.id,
            note: body.note ?? '',
            idempotencyKey,
            requestFingerprint: expected,
          },
        ],
        { session },
      );
      await audit.record(
        {
          action: AUDIT_ACTIONS.INVENTORY_ADJUSTED,
          actor,
          ...productTarget(product._id),
          metadata: {
            slug: product.slug,
            variantId: variant._id.toString(),
            sku: variant.sku,
            reason: body.reason,
            delta,
            stockBefore: stockAfter - delta,
            stockAfter,
            note: body.note ?? '',
            movementId: movement._id.toString(),
          },
          context,
        },
        { session },
      );
      return movement;
    });
    return done(movement, false);
  } catch (err) {
    // Two requests with the same key at the same moment: the second insert hits the unique
    // index and its whole transaction (stock change included) is rolled back.
    if (err?.code === 11000 && err.keyPattern?.idempotencyKey) {
      const first = await InventoryMovement.findOne({ idempotencyKey });
      if (first) return done(replay(first, expected), true);
    }
    throw err;
  }
}

/**
 * Variant-level stock list. Filters: q (product name contains, or exact SKU), stock (`in`,
 * `low`: at or below the variant's threshold, `out`), categoryId (subtree), brandId,
 * productId. Lowest stock first.
 */
export async function listInventory({ page, limit, q, stock, categoryId, brandId, productId }) {
  const match = { deletedAt: null };
  if (categoryId) match.categoryPath = new ObjectId(categoryId);
  if (brandId) match.brand = new ObjectId(brandId);
  if (productId) match._id = new ObjectId(productId);
  const rowMatch = {};
  if (q) {
    const sku = q.toUpperCase();
    match.$or = [{ name: new RegExp(escapeRegex(q), 'i') }, { 'variants.sku': sku }];
    // A SKU search lists that variant only; a name search lists all of the product's variants.
    rowMatch.$or = [{ name: new RegExp(escapeRegex(q), 'i') }, { 'variants.sku': sku }];
  }
  const threshold = {
    $ifNull: ['$variants.lowStockThreshold', CATALOGUE_LIMITS.DEFAULT_LOW_STOCK_THRESHOLD],
  };
  if (stock === 'out') rowMatch['variants.stock'] = 0;
  if (stock === 'in') rowMatch['variants.stock'] = { $gt: 0 };
  if (stock === 'low') {
    rowMatch.$expr = {
      $and: [{ $gt: ['$variants.stock', 0] }, { $lte: ['$variants.stock', threshold] }],
    };
  }

  // Aggregation stages are built here from validated values (not subject to sanitizeFilter).
  const [result] = await Product.aggregate([
    { $match: match },
    { $unwind: '$variants' },
    { $match: rowMatch },
    { $sort: { 'variants.stock': 1, name: 1, 'variants.sku': 1 } },
    {
      $facet: {
        rows: [{ $skip: (page - 1) * limit }, { $limit: limit }],
        total: [{ $count: 'count' }],
      },
    },
  ]);
  const total = result.total[0]?.count ?? 0;
  return {
    items: result.rows.map((p) => {
      const v = p.variants;
      const image = (v.image && p.images.find((img) => img._id.equals(v.image))) ?? p.images[0];
      return {
        productId: p._id.toString(),
        productName: p.name,
        productSlug: p.slug,
        productStatus: p.status,
        variantId: v._id.toString(),
        sku: v.sku,
        optionValues: { ...(v.optionValues ?? {}) },
        stock: v.stock,
        lowStockThreshold: v.lowStockThreshold ?? null,
        stockStatus: stockStatus(v.stock, v.lowStockThreshold),
        variantStatus: v.status,
        image: image ? { url: image.url, alt: image.alt ?? '' } : null,
        updatedAt: v.updatedAt ?? p.updatedAt,
      };
    }),
    meta: paginationMeta({ page, limit, total }),
  };
}

/** Stock history, newest first. Filters: productId, variantId (with productId), reason. */
export async function listMovements({ page, limit, productId, variantId, reason }) {
  const filter = {};
  if (productId) filter.product = productId;
  if (variantId) filter.variantId = variantId;
  if (reason) filter.reason = reason;
  const [movements, total] = await Promise.all([
    InventoryMovement.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    InventoryMovement.countDocuments(filter),
  ]);
  const ids = (key) => [...new Set(movements.map((m) => m[key]?.toString()).filter(Boolean))];
  const lookup = async (Model, list, projection) =>
    list.length
      ? Object.fromEntries(
          (
            await Model.find(
              { _id: mongoose.trusted({ $in: list.map((id) => new ObjectId(id)) }) },
              projection,
            ).lean()
          ).map((doc) => [doc._id.toString(), doc]),
        )
      : {};
  const [actors, products] = await Promise.all([
    lookup(User, ids('actor'), { name: 1, email: 1 }),
    lookup(Product, ids('product'), { name: 1 }),
  ]);
  return {
    movements: movements.map((m) => toPublicMovement(m, { actors, products })),
    meta: paginationMeta({ page, limit, total }),
  };
}
