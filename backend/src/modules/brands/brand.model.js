import mongoose from 'mongoose';
import { CATALOGUE_STATUSES } from '@shop/shared/constants/catalogue';
import { SLUG_PATTERN } from '@shop/shared/schemas/catalogue';
import { imageRefSchema, seoSchema } from '../media/imageRef.schema.js';

const { Schema } = mongoose;

/** Product brand (docs/DATABASE_SCHEMA.md `brands`). */
const brandSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    slug: { type: String, required: true, lowercase: true, maxlength: 120, match: SLUG_PATTERN },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    website: { type: String, trim: true, maxlength: 300, default: null },
    logo: { type: imageRefSchema, default: null },
    status: {
      type: String,
      enum: Object.values(CATALOGUE_STATUSES),
      default: CATALOGUE_STATUSES.ACTIVE,
    },
    sortOrder: { type: Number, default: 0, min: 0 },
    seo: { type: seoSchema, default: () => ({}) },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    // Incremented whenever a product is attached (in that transaction), so a concurrent delete
    // conflicts with it instead of leaving a dangling reference. Internal.
    assignmentVersion: { type: Number, default: 0 },
  },
  { timestamps: true },
);

brandSchema.index({ slug: 1 }, { unique: true });
// "Acme" and "ACME" are the same brand.
brandSchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
brandSchema.index({ status: 1, sortOrder: 1 });

export const Brand = mongoose.models.Brand ?? mongoose.model('Brand', brandSchema);
