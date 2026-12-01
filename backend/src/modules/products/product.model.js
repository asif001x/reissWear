import mongoose from 'mongoose';
import {
  CATALOGUE_LIMITS as LIMITS,
  PRODUCT_STATUSES,
  PRODUCT_TYPES,
  VARIANT_STATUSES,
} from '@shop/shared/constants/catalogue';
import { SLUG_PATTERN } from '@shop/shared/schemas/catalogue';
import { seoSchema } from '../media/imageRef.schema.js';

const { Schema } = mongoose;

const isMoney = (value) => value === null || (Number.isInteger(value) && value >= 0);
const money = (extra = {}) => ({
  type: Number,
  validate: { validator: isMoney, message: 'Amounts are non-negative whole minor units' },
  ...extra,
});

/** Gallery image. Array order is display order; the first image is the primary one. */
const productImageSchema = new Schema({
  media: { type: Schema.Types.ObjectId, ref: 'Media', required: true },
  url: { type: String, required: true, maxlength: 500 },
  alt: { type: String, trim: true, maxlength: 200, default: '' },
  width: { type: Number, default: null },
  height: { type: Number, default: null },
});

const optionSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 30 },
    values: { type: [String], default: [] },
  },
  { _id: false },
);

/**
 * Sellable unit (ADR-005). Stock lives here and changes only through inventory adjustments or
 * order processing: conditional `$inc` updates that also write an `inventoryMovements` row.
 */
const variantSchema = new Schema(
  {
    sku: { type: String, required: true, uppercase: true, trim: true, maxlength: 64 },
    // { Size: 'M', Color: 'Red' }; empty for a simple product's single variant.
    optionValues: { type: Map, of: String, default: () => new Map() },
    price: money({ required: true }),
    compareAtPrice: money({ default: null }),
    // Admin only: never part of a public response.
    costPrice: money({ default: null }),
    stock: {
      type: Number,
      default: 0,
      min: 0,
      validate: { validator: Number.isInteger, message: 'Stock is a whole number' },
    },
    lowStockThreshold: { type: Number, default: null, min: 0 },
    // `_id` of one of the product's images.
    image: { type: Schema.Types.ObjectId, default: null },
    status: {
      type: String,
      enum: Object.values(VARIANT_STATUSES),
      default: VARIANT_STATUSES.ACTIVE,
    },
  },
  { timestamps: true },
);

const maxItems = (max, label) => ({
  validator: (list) => list.length <= max,
  message: `At most ${max} ${label}`,
});

/**
 * Product (docs/DATABASE_SCHEMA.md `products`). Only `active` products are public, and the
 * service only lets a product become (and stay) active while it passes the publishing rules.
 * Deleting is a soft delete (`deletedAt` + `archived`): order history keeps pointing at it.
 */
const productSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 200 },
    slug: { type: String, required: true, lowercase: true, maxlength: 120, match: SLUG_PATTERN },
    type: {
      type: String,
      enum: Object.values(PRODUCT_TYPES),
      default: PRODUCT_TYPES.SIMPLE,
    },
    status: {
      type: String,
      enum: Object.values(PRODUCT_STATUSES),
      default: PRODUCT_STATUSES.DRAFT,
    },
    shortDescription: { type: String, trim: true, maxlength: 500, default: '' },
    // Plain text (never rendered as HTML).
    description: { type: String, trim: true, maxlength: 10_000, default: '' },
    category: { type: Schema.Types.ObjectId, ref: 'Category', default: null },
    // The category and all its ancestors, so filtering by a parent matches its subtree.
    categoryPath: { type: [Schema.Types.ObjectId], default: [] },
    brand: { type: Schema.Types.ObjectId, ref: 'Brand', default: null },
    tags: {
      type: [String],
      default: [],
      validate: maxItems(LIMITS.PRODUCT_MAX_TAGS, 'tags'),
    },
    images: {
      type: [productImageSchema],
      default: [],
      validate: maxItems(LIMITS.PRODUCT_MAX_IMAGES, 'images'),
    },
    options: {
      type: [optionSchema],
      default: [],
      validate: maxItems(LIMITS.PRODUCT_MAX_OPTIONS, 'options'),
    },
    variants: {
      type: [variantSchema],
      default: [],
      validate: maxItems(LIMITS.PRODUCT_MAX_VARIANTS, 'variants'),
    },
    // Denormalised by the service (sorting, filtering, list views): prices of active variants,
    // stock of all variants.
    minPrice: money({ default: null }),
    maxPrice: money({ default: null }),
    totalStock: { type: Number, default: 0, min: 0 },
    // Units sold in orders that are not cancelled. Changed only by productSales.service.js, in
    // the transaction that places or cancels the order; `npm run sales:backfill` recalculates it.
    soldCount: { type: Number, default: 0, min: 0 },
    isFeatured: { type: Boolean, default: false },
    seo: { type: seoSchema, default: () => ({}) },
    publishedAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

productSchema.index({ slug: 1 }, { unique: true });
// Unique across all products. Partial: a draft without variants has no SKU to index (otherwise
// every such draft would collide on "null"). Duplicates inside one product are checked by the
// service.
productSchema.index(
  { 'variants.sku': 1 },
  { unique: true, partialFilterExpression: { 'variants.sku': { $exists: true } } },
);
productSchema.index({ deletedAt: 1, updatedAt: -1 });
productSchema.index({ categoryPath: 1 });
productSchema.index({ brand: 1 });
productSchema.index({ status: 1, categoryPath: 1, minPrice: 1 });
productSchema.index({ status: 1, brand: 1, minPrice: 1 });
productSchema.index({ 'variants.stock': 1 });
// Storefront (Phase 4): default "featured" order and "newest" order of active products.
productSchema.index({ status: 1, isFeatured: -1, publishedAt: -1 });
productSchema.index({ status: 1, publishedAt: -1 });
// "Best selling" order (most units first, then newest).
productSchema.index({ status: 1, soldCount: -1, publishedAt: -1 });
// Storefront search (the only text index of the collection). Words, not substrings: no
// unanchored regex scans over the catalogue.
productSchema.index(
  { name: 'text', tags: 'text', 'variants.sku': 'text', shortDescription: 'text' },
  {
    name: 'product_search',
    weights: { name: 10, tags: 5, 'variants.sku': 5, shortDescription: 1 },
    default_language: 'english',
  },
);

export const Product = mongoose.models.Product ?? mongoose.model('Product', productSchema);
