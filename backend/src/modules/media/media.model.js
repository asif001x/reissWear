import mongoose from 'mongoose';

const { Schema } = mongoose;

/** Entities that can use an uploaded image. */
export const MEDIA_ENTITY_TYPES = Object.freeze({
  CATEGORY: 'category',
  BRAND: 'brand',
  PRODUCT: 'product',
  // Payment method logos (Phase 8).
  PAYMENT_METHOD: 'payment_method',
  // The store logo (settings group `general`).
  SETTING: 'setting',
});

const usageSchema = new Schema(
  {
    entityType: { type: String, enum: Object.values(MEDIA_ENTITY_TYPES), required: true },
    entityId: { type: Schema.Types.ObjectId, required: true },
  },
  { _id: false },
);

/**
 * Every stored file (docs/DATABASE_SCHEMA.md `media`). `usage` lists the entities that
 * reference it, maintained in the same transaction as the reference, so a file is deleted only
 * once nothing points to it (media.service `removeUnusedMedia`). `key` is the provider's
 * server-generated identifier; it is never shown to clients and never built from user input.
 */
const mediaSchema = new Schema(
  {
    // 's3' (ADR-024). 'local' only describes documents created before S3: they are not
    // migrated and their files are no longer served; nothing reads or writes local files.
    provider: { type: String, enum: ['s3', 'local'], required: true },
    key: { type: String, required: true, maxlength: 200 },
    url: { type: String, required: true, maxlength: 500 },
    mimeType: { type: String, enum: ['image/webp'], required: true },
    sizeBytes: { type: Number, required: true, min: 1 },
    width: { type: Number, required: true, min: 1 },
    height: { type: Number, required: true, min: 1 },
    // For display only (cleaned, never used in a path).
    originalName: { type: String, maxlength: 120, default: null },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    usage: { type: [usageSchema], default: [] },
  },
  { timestamps: true },
);

mediaSchema.index({ key: 1 }, { unique: true });
mediaSchema.index({ 'usage.entityId': 1 });

export const Media = mongoose.models.Media ?? mongoose.model('Media', mediaSchema);
