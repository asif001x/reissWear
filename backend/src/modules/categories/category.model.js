import mongoose from 'mongoose';
import { CATALOGUE_LIMITS, CATALOGUE_STATUSES } from '@shop/shared/constants/catalogue';
import { SLUG_PATTERN } from '@shop/shared/schemas/catalogue';
import { imageRefSchema, seoSchema } from '../media/imageRef.schema.js';

const { Schema } = mongoose;

const ancestorSchema = new Schema(
  {
    _id: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    slug: { type: String, required: true },
  },
  { _id: false },
);

/**
 * Category tree with materialised ancestors (docs/DATABASE_SCHEMA.md `categories`).
 * `ancestors` is ordered root → parent and `level` = ancestors.length (0 = top level), so a
 * category's breadcrumbs and subtree (`'ancestors._id': id`) are single indexed reads. The
 * service keeps both in step when a category is moved or renamed, in one transaction.
 */
const categorySchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    slug: { type: String, required: true, lowercase: true, maxlength: 120, match: SLUG_PATTERN },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    parent: { type: Schema.Types.ObjectId, ref: 'Category', default: null },
    ancestors: { type: [ancestorSchema], default: [] },
    level: { type: Number, default: 0, min: 0, max: CATALOGUE_LIMITS.CATEGORY_MAX_DEPTH - 1 },
    image: { type: imageRefSchema, default: null },
    status: {
      type: String,
      enum: Object.values(CATALOGUE_STATUSES),
      default: CATALOGUE_STATUSES.ACTIVE,
    },
    sortOrder: { type: Number, default: 0, min: 0 },
    seo: { type: seoSchema, default: () => ({}) },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    // Incremented whenever a product or subcategory is attached, inside that transaction, so a
    // concurrent delete conflicts with it instead of leaving a dangling reference. Internal.
    assignmentVersion: { type: Number, default: 0 },
  },
  { timestamps: true },
);

categorySchema.index({ slug: 1 }, { unique: true });
categorySchema.index({ parent: 1, sortOrder: 1 });
categorySchema.index({ 'ancestors._id': 1 });
categorySchema.index({ status: 1, level: 1 });

export const Category = mongoose.models.Category ?? mongoose.model('Category', categorySchema);
