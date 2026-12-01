import mongoose from 'mongoose';
import { INVENTORY_REASONS } from '@shop/shared/constants/catalogue';

const { Schema } = mongoose;

export const MOVEMENT_REFERENCE_TYPES = Object.freeze({
  MANUAL: 'manual', // staff adjustment
  VARIANT: 'variant', // opening stock when a variant was created
  ORDER: 'order', // Phase 6+
});

/**
 * Append-only stock ledger (docs/DATABASE_SCHEMA.md `inventoryMovements`). Every stock change
 * writes exactly one row in the same transaction as the change; rows are never updated or
 * deleted (the hooks below refuse it), so the history always explains the current stock.
 */
const movementSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    variantId: { type: Schema.Types.ObjectId, required: true },
    // Snapshot: the variant's SKU when the movement happened.
    sku: { type: String, required: true },
    delta: {
      type: Number,
      required: true,
      validate: {
        validator: (v) => Number.isInteger(v) && v !== 0,
        message: 'A movement changes stock by a non-zero whole number',
      },
    },
    stockAfter: { type: Number, required: true, min: 0 },
    reason: { type: String, enum: Object.values(INVENTORY_REASONS), required: true },
    reference: {
      type: { type: String, enum: Object.values(MOVEMENT_REFERENCE_TYPES), required: true },
      id: { type: Schema.Types.ObjectId, default: null },
    },
    // Staff member, or null for system processes.
    actor: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    note: { type: String, trim: true, maxlength: 300, default: '' },
    // `Idempotency-Key` of the adjustment request (unique when present): a retried request
    // finds its earlier movement instead of changing stock twice.
    idempotencyKey: { type: String, default: undefined },
    // What was requested under that key, to tell a retry from a different request.
    requestFingerprint: { type: String, default: undefined },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

movementSchema.index({ product: 1, variantId: 1, createdAt: -1 });
movementSchema.index({ 'reference.id': 1 });
movementSchema.index({ createdAt: -1 });
movementSchema.index(
  { idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);

const refuse = function refuse() {
  throw new Error('inventoryMovements are append-only');
};
for (const op of [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'findOneAndReplace',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
]) {
  movementSchema.pre(op, refuse);
}

export const InventoryMovement =
  mongoose.models.InventoryMovement ?? mongoose.model('InventoryMovement', movementSchema);
