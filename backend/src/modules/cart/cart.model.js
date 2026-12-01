import mongoose from 'mongoose';
import { CART_LIMITS } from '@shop/shared/constants/commerce';

const { Schema } = mongoose;

/**
 * One server cart per customer (docs/DATABASE_SCHEMA.md `carts`, Phase 5). A line names a
 * product and one of its variants. The snapshot fields (slug, SKU, name, image, options) are
 * only for display when the product can no longer be loaded; `seenPrice` is the unit price the
 * customer last saw, used to tell them when the price changed. Neither is ever used to price
 * anything: prices and stock are always read live from the catalogue (cart.pricing.js), and
 * checkout re-checks everything. Adding to a cart reserves no stock.
 */
const lineSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    variantId: { type: Schema.Types.ObjectId, required: true },
    slug: { type: String, required: true },
    sku: { type: String, required: true },
    name: { type: String, required: true },
    image: { type: { url: String, alt: String, _id: false }, default: null },
    optionValues: { type: Map, of: String, default: () => new Map() },
    quantity: {
      type: Number,
      required: true,
      min: 1,
      max: CART_LIMITS.MAX_LINE_QUANTITY,
      validate: { validator: Number.isInteger, message: 'Quantity must be a whole number' },
    },
    seenPrice: { type: Number, required: true, min: 0 },
    addedAt: { type: Date, default: Date.now },
  },
  { timestamps: { createdAt: false, updatedAt: true } },
);

const cartSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    items: {
      type: [lineSchema],
      default: [],
      validate: [
        {
          validator: (lines) => lines.length <= CART_LIMITS.MAX_LINES,
          message: `A cart holds at most ${CART_LIMITS.MAX_LINES} items`,
        },
        {
          // One line per variant: adding the same variant again raises its quantity.
          validator: (lines) =>
            new Set(lines.map((l) => l.variantId.toString())).size === lines.length,
          message: 'A variant can only appear once in a cart',
        },
      ],
    },
    // Refreshed on every change; an untouched cart is removed by the TTL index.
    expiresAt: { type: Date, required: true },
  },
  {
    timestamps: true,
    // Read-modify-write: a concurrent change to the same cart fails (and is retried by the
    // service) instead of being lost or creating a duplicate line.
    optimisticConcurrency: true,
  },
);

cartSchema.index({ user: 1 }, { unique: true });
cartSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const cartExpiry = (from = new Date()) =>
  new Date(from.getTime() + CART_LIMITS.TTL_DAYS * 24 * 60 * 60 * 1000);

export const Cart = mongoose.models.Cart ?? mongoose.model('Cart', cartSchema);
