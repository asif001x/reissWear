import mongoose from 'mongoose';
import { SHIPPING_METHOD_STATUSES } from '@shop/shared/constants/commerce';

const { Schema } = mongoose;

const money = (extra = {}) => ({
  type: Number,
  min: 0,
  validate: {
    validator: (v) => v === null || Number.isInteger(v),
    message: 'Amounts are whole minor units',
  },
  ...extra,
});

/**
 * Shipping methods (Phase 6): the simplest configurable model. A method has a flat fee,
 * optionally free from a subtotal (`freeOverAmount`), and may be limited to some countries
 * (empty list: everywhere). Fees are calculated only on the server (`shippingFee` in
 * @shop/shared/constants/commerce) and copied into the order, so changing a method never
 * changes an existing order. Zones and weight-based rates (docs/DATABASE_SCHEMA.md
 * `shippingZones`) can replace this later without touching orders.
 */
const shippingMethodSchema = new Schema(
  {
    // Public identifier used by checkout (e.g. `standard`).
    code: { type: String, required: true, trim: true, lowercase: true, maxlength: 40 },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, trim: true, maxlength: 200, default: '' },
    fee: money({ required: true }),
    freeOverAmount: money({ default: null }),
    countries: { type: [String], default: [] },
    estimatedDaysMin: { type: Number, min: 0, max: 90, default: null },
    estimatedDaysMax: { type: Number, min: 0, max: 90, default: null },
    status: {
      type: String,
      enum: Object.values(SHIPPING_METHOD_STATUSES),
      default: SHIPPING_METHOD_STATUSES.ACTIVE,
    },
    sortOrder: { type: Number, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

shippingMethodSchema.index({ code: 1 }, { unique: true });
shippingMethodSchema.index({ status: 1, sortOrder: 1 });

export const ShippingMethod =
  mongoose.models.ShippingMethod ?? mongoose.model('ShippingMethod', shippingMethodSchema);
