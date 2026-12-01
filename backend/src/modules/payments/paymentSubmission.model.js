import mongoose from 'mongoose';
import {
  ORDER_ACTOR_TYPES,
  PAYMENT_ACCOUNT_TYPES,
  PAYMENT_LIMITS,
  PAYMENT_METHOD_KINDS,
  PAYMENT_SUBMISSION_STATUSES,
} from '@shop/shared/constants/commerce';

const { Schema } = mongoose;
const STATUSES = Object.values(PAYMENT_SUBMISSION_STATUSES);

const historySchema = new Schema(
  {
    from: { type: String, enum: [...STATUSES, null], default: null },
    to: { type: String, enum: STATUSES, required: true },
    actorType: { type: String, enum: Object.values(ORDER_ACTOR_TYPES), required: true },
    actor: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    note: { type: String, default: '' },
    at: { type: Date, required: true },
  },
  { _id: false },
);

/**
 * One customer submission of manual payment details (Phase 8, docs/DATABASE_SCHEMA.md
 * `paymentSubmissions`). Append-only history: documents are never deleted, and after creation
 * only the decision fields change, each change appending to `statusHistory`.
 *
 * - `amount` is the order's grand total, copied by the server (never client input).
 * - `method` snapshots the receiving account shown to the customer when they submitted.
 * - `screenshot` points at the PRIVATE store (no URL): it is only streamed by endpoints that
 *   check ownership (customer) or `payment:read` (staff).
 * - `open` (submitted/under review) is unique per order: one decision pending at a time.
 * - `holdsTransactionId` (open or verified, with an id) is unique per method + transaction id:
 *   the same transfer cannot be claimed twice. A rejected submission releases its id.
 */
const paymentSubmissionSchema = new Schema(
  {
    order: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    orderNumber: { type: String, required: true },
    // null: a guest order's submission
    user: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    customer: {
      name: { type: String, required: true },
      email: { type: String, default: null },
    },
    attempt: { type: Number, min: 1, required: true },
    method: {
      methodId: { type: Schema.Types.ObjectId, required: true },
      code: { type: String, required: true },
      kind: { type: String, enum: Object.values(PAYMENT_METHOD_KINDS), required: true },
      displayName: { type: String, required: true },
      accountNumber: { type: String, default: '' },
      accountName: { type: String, default: '' },
      accountType: {
        type: String,
        enum: [...Object.values(PAYMENT_ACCOUNT_TYPES), null],
        default: null,
      },
    },
    amount: { type: Number, min: 0, required: true },
    currency: { type: String, required: true },
    transactionId: { type: String, maxlength: PAYMENT_LIMITS.TRANSACTION_ID_MAX, default: null },
    senderPhone: { type: String, default: null },
    reference: { type: String, maxlength: PAYMENT_LIMITS.REFERENCE_MAX, default: '' },
    screenshot: {
      type: {
        key: { type: String, required: true },
        mimeType: { type: String, required: true },
        sizeBytes: { type: Number, required: true },
        width: { type: Number, required: true },
        height: { type: Number, required: true },
        _id: false,
      },
      default: null,
    },
    status: { type: String, enum: STATUSES, default: PAYMENT_SUBMISSION_STATUSES.SUBMITTED },
    open: { type: Boolean, default: true },
    holdsTransactionId: { type: Boolean, default: false },
    statusHistory: { type: [historySchema], default: [] },
    submittedAt: { type: Date, required: true },
    reviewStartedAt: { type: Date, default: null },
    reviewStartedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null },
    decidedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    // Shown to the customer.
    rejectionReason: {
      type: String,
      maxlength: PAYMENT_LIMITS.REJECTION_REASON_MAX,
      default: '',
    },
    // Staff only.
    verificationNote: { type: String, maxlength: 300, default: '' },
  },
  { timestamps: true },
);

paymentSubmissionSchema.index(
  { order: 1 },
  { unique: true, partialFilterExpression: { open: true }, name: 'one_open_submission_per_order' },
);
paymentSubmissionSchema.index(
  { 'method.code': 1, transactionId: 1 },
  {
    unique: true,
    partialFilterExpression: { holdsTransactionId: true },
    name: 'unique_transaction_per_method',
  },
);
paymentSubmissionSchema.index({ order: 1, submittedAt: -1 });
paymentSubmissionSchema.index({ submittedAt: -1, _id: -1 });
paymentSubmissionSchema.index({ status: 1, submittedAt: -1, _id: -1 });
paymentSubmissionSchema.index({ 'method.code': 1, submittedAt: -1 });
paymentSubmissionSchema.index({ transactionId: 1 });
paymentSubmissionSchema.index({ orderNumber: 1 });
paymentSubmissionSchema.index({ 'customer.email': 1, submittedAt: -1 });

export const PaymentSubmission =
  mongoose.models.PaymentSubmission ?? mongoose.model('PaymentSubmission', paymentSubmissionSchema);
