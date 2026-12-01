import mongoose from 'mongoose';
import {
  PAYMENT_ACCOUNT_TYPES,
  PAYMENT_GATEWAY_PROVIDERS,
  PAYMENT_LIMITS,
  PAYMENT_METHOD_KINDS,
  PAYMENT_METHOD_STATUSES,
  SCREENSHOT_POLICIES,
} from '@shop/shared/constants/commerce';
import { imageRefSchema } from '../media/imageRef.schema.js';

const { Schema } = mongoose;

/**
 * Payment methods offered at checkout (Phase 8, docs/DATABASE_SCHEMA.md `paymentMethods`).
 * Cash on delivery exists once (code `cod`). Manual methods (bKash, Nagad): the customer sends
 * money outside the shop and submits the transaction details for staff to verify. Gateway
 * methods (SSLCommerz) are configuration only: `provider` names the future integration, and
 * the method cannot be enabled until that provider is implemented (integrations/payments).
 * No gateway or provider API is called. Receiving accounts are configured by an admin; nothing
 * is hard-coded.
 */
const paymentMethodSchema = new Schema(
  {
    code: { type: String, required: true, lowercase: true, trim: true, maxlength: 40 },
    kind: { type: String, enum: Object.values(PAYMENT_METHOD_KINDS), required: true },
    // Gateway methods only: which provider integration they need. Credentials never live here
    // (they would come from the environment when an integration exists).
    provider: {
      type: String,
      enum: [...Object.values(PAYMENT_GATEWAY_PROVIDERS), null],
      default: null,
    },
    displayName: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, trim: true, maxlength: 200, default: '' },
    instructions: {
      type: String,
      trim: true,
      maxlength: PAYMENT_LIMITS.INSTRUCTIONS_MAX,
      default: '',
    },
    accountNumber: {
      type: String,
      trim: true,
      maxlength: PAYMENT_LIMITS.ACCOUNT_NUMBER_MAX,
      default: '',
    },
    accountName: { type: String, trim: true, maxlength: 100, default: '' },
    accountType: {
      type: String,
      enum: [...Object.values(PAYMENT_ACCOUNT_TYPES), null],
      default: null,
    },
    logo: { type: imageRefSchema, default: null },
    requireTransactionId: { type: Boolean, default: true },
    requireSenderPhone: { type: Boolean, default: true },
    screenshotPolicy: {
      type: String,
      enum: Object.values(SCREENSHOT_POLICIES),
      default: SCREENSHOT_POLICIES.OPTIONAL,
    },
    status: {
      type: String,
      enum: Object.values(PAYMENT_METHOD_STATUSES),
      default: PAYMENT_METHOD_STATUSES.INACTIVE,
    },
    sortOrder: { type: Number, min: 0, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

paymentMethodSchema.index({ code: 1 }, { unique: true });
paymentMethodSchema.index({ status: 1, sortOrder: 1 });

export const PaymentMethod =
  mongoose.models.PaymentMethod ?? mongoose.model('PaymentMethod', paymentMethodSchema);
