import mongoose from 'mongoose';
import {
  ORDER_ACTOR_TYPES,
  ORDER_LIMITS,
  ORDER_STATUSES,
  PAYMENT_METHOD_KINDS,
  PAYMENT_STATUSES,
} from '@shop/shared/constants/commerce';
import { COURIER_PROVIDERS, COURIER_SUBMISSION_STATUSES } from '@shop/shared/constants/courier';

const { Schema } = mongoose;

/**
 * Orders (Phases 6–7, docs/DATABASE_SCHEMA.md `orders`). An order is a snapshot of the purchase:
 * items, prices, address, shipping method and totals are copied at placement and never re-read
 * from the catalogue, the address book or the shipping settings. After placement only the
 * lifecycle fields change (status, payment status, history, cancellation, internal notes).
 */

const int = (extra = {}) => ({
  type: Number,
  min: 0,
  validate: { validator: Number.isInteger, message: 'Must be a whole number' },
  ...extra,
});

const itemSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    variantId: { type: Schema.Types.ObjectId, required: true },
    slug: { type: String, required: true },
    sku: { type: String, required: true },
    name: { type: String, required: true },
    variantLabel: { type: String, default: '' },
    optionValues: { type: Map, of: String, default: () => new Map() },
    image: { type: { url: String, alt: String, _id: false }, default: null },
    unitPrice: int({ required: true }),
    compareAtPrice: { type: Number, min: 0, default: null },
    quantity: int({ required: true, min: 1 }),
    lineTotal: int({ required: true }),
  },
  { _id: false },
);

const addressSchema = new Schema(
  {
    fullName: { type: String, required: true },
    phone: { type: String, required: true },
    line1: { type: String, required: true },
    line2: { type: String, default: null },
    area: { type: String, default: null },
    city: { type: String, required: true },
    state: { type: String, required: true },
    postalCode: { type: String, default: null },
    country: { type: String, required: true },
  },
  { _id: false },
);

const historySchema = new Schema(
  {
    from: { type: String, enum: [...Object.values(ORDER_STATUSES), null], default: null },
    to: { type: String, enum: Object.values(ORDER_STATUSES), required: true },
    actorType: { type: String, enum: Object.values(ORDER_ACTOR_TYPES), required: true },
    actor: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    // Staff only: never returned to customers.
    note: { type: String, default: '' },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const noteSchema = new Schema(
  {
    body: { type: String, required: true, maxlength: ORDER_LIMITS.INTERNAL_NOTE_MAX },
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    at: { type: Date, required: true },
  },
  { _id: true },
);

// One courier status as Steadfast reported it, and where we learned it.
const courierHistorySchema = new Schema(
  {
    status: { type: String, required: true, maxlength: 64 },
    source: {
      type: String,
      enum: ['submission', 'webhook', 'refresh', 'reconcile'],
      required: true,
    },
    at: { type: Date, required: true },
  },
  { _id: false },
);

/**
 * Courier (Steadfast) information, null until the order is first sent. `attemptId` claims one
 * send at a time (set atomically with `submissionStatus: pending`). No API credentials and no
 * request/response payloads are stored: only what staff and the customer need.
 */
const courierSchema = new Schema(
  {
    provider: { type: String, enum: Object.values(COURIER_PROVIDERS), required: true },
    submissionStatus: {
      type: String,
      enum: Object.values(COURIER_SUBMISSION_STATUSES),
      required: true,
    },
    attemptId: { type: String, default: null },
    attemptedAt: { type: Date, default: null },
    attemptedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    // Minor units, computed by the server when the order was sent.
    codAmount: { type: Number, min: 0, default: null },
    consignmentId: { type: String, default: null, maxlength: 40 },
    trackingCode: { type: String, default: null, maxlength: 60 },
    submittedAt: { type: Date, default: null },
    deliveryStatus: { type: String, default: null, maxlength: 64 },
    deliveryStatusAt: { type: Date, default: null },
    lastSyncedAt: { type: Date, default: null },
    // Last webhook processed, and the lock held while one is being processed (concurrent
    // repeats make one status lookup; released when done, also on failure).
    lastWebhookAt: { type: Date, default: null },
    webhookLockedAt: { type: Date, default: null },
    statusHistory: { type: [courierHistorySchema], default: [] },
    lastError: {
      type: {
        code: { type: String, required: true, maxlength: 60 },
        message: { type: String, required: true, maxlength: 400 },
        at: { type: Date, required: true },
        _id: false,
      },
      default: null,
    },
  },
  { _id: false },
);

const orderSchema = new Schema(
  {
    orderNumber: { type: String, required: true },
    // null: a guest order (placed without an account; reached with its private key).
    user: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    customer: {
      name: { type: String, required: true },
      // Guests may leave it out.
      email: { type: String, default: null },
      phone: { type: String, default: null },
    },
    items: {
      type: [itemSchema],
      validate: { validator: (list) => list.length > 0, message: 'An order has items' },
    },
    shippingAddress: { type: addressSchema, required: true },
    deliveryInstructions: { type: String, default: '' },
    shippingMethod: {
      methodId: { type: Schema.Types.ObjectId, required: true },
      code: { type: String, required: true },
      name: { type: String, required: true },
      description: { type: String, default: '' },
      fee: int({ required: true }),
      estimatedDaysMin: { type: Number, default: null },
      estimatedDaysMax: { type: Number, default: null },
    },
    // Integer minor units. discountTotal and taxTotal are 0 until discounts and tax exist.
    totals: {
      currency: { type: String, required: true },
      subtotal: int({ required: true }),
      discountTotal: int({ default: 0 }),
      taxTotal: int({ default: 0 }),
      shippingTotal: int({ required: true }),
      grandTotal: int({ required: true }),
    },
    // The payment method's code (`cod`, `bkash`, ...). Phase 8 added configurable methods, so
    // this is no longer an enum; `paymentDetails` snapshots what the customer chose.
    paymentMethod: { type: String, required: true },
    paymentDetails: {
      type: {
        methodId: { type: Schema.Types.ObjectId, default: null },
        kind: { type: String, enum: Object.values(PAYMENT_METHOD_KINDS), required: true },
        displayName: { type: String, required: true },
        _id: false,
      },
      // Orders placed before Phase 8 have none: they are cash on delivery.
      default: null,
    },
    paymentStatus: {
      type: String,
      enum: Object.values(PAYMENT_STATUSES),
      default: PAYMENT_STATUSES.UNPAID,
    },
    payment: {
      paidAt: { type: Date, default: null },
      recordedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
      note: { type: String, default: '' },
      // Manual methods: the verified submission and its transaction id.
      submission: { type: Schema.Types.ObjectId, ref: 'PaymentSubmission', default: null },
      transactionId: { type: String, default: null },
    },
    status: { type: String, enum: Object.values(ORDER_STATUSES), default: ORDER_STATUSES.PENDING },
    statusHistory: { type: [historySchema], default: [] },
    customerNote: { type: String, default: '' },
    internalNotes: { type: [noteSchema], default: [] },
    cancellation: {
      type: {
        reason: { type: String, default: '' },
        actorType: { type: String, enum: Object.values(ORDER_ACTOR_TYPES), required: true },
        actor: { type: Schema.Types.ObjectId, ref: 'User', default: null },
        at: { type: Date, required: true },
        _id: false,
      },
      default: null,
    },
    // Set exactly once, in the cancelling transaction: the stock of this order has been put
    // back. The cancel update is conditional on it being null, so stock is never restored twice.
    inventoryRestoredAt: { type: Date, default: null },
    placedAt: { type: Date, required: true },
    confirmedAt: { type: Date, default: null },
    shippedAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    // Courier (Steadfast): null for orders never sent (all orders before the integration).
    courier: { type: courierSchema, default: null },
    // Guest orders: SHA-256 of the private access keys (orders/guestAccess.js). Never returned.
    guestKeyHashes: { type: [String], default: undefined, select: false },
    // Order placement retries (docs/ARCHITECTURE.md §4.7): unique per customer.
    idempotencyKey: { type: String, required: true },
    requestFingerprint: { type: String, required: true },
  },
  { timestamps: true },
);

orderSchema.index({ orderNumber: 1 }, { unique: true });
orderSchema.index({ user: 1, idempotencyKey: 1 }, { unique: true });
// List sorts are `placedAt` with `_id` as the tie-breaker, so both are in the index keys.
orderSchema.index({ user: 1, placedAt: -1, _id: -1 });
orderSchema.index({ status: 1, placedAt: -1, _id: -1 });
orderSchema.index({ paymentStatus: 1, placedAt: -1, _id: -1 });
orderSchema.index({ placedAt: -1, _id: -1 });
orderSchema.index({ 'customer.email': 1, placedAt: -1 });
orderSchema.index({ 'items.product': 1 });
// Webhooks find the order by Steadfast's consignment id; one order per consignment.
orderSchema.index(
  { 'courier.consignmentId': 1 },
  {
    unique: true,
    name: 'courier_consignment_unique',
    partialFilterExpression: { 'courier.consignmentId': { $type: 'string' } },
  },
);

export const Order = mongoose.models.Order ?? mongoose.model('Order', orderSchema);
