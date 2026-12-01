// Cart, checkout and order constants (Phases 5–7, docs/ARCHITECTURE.md §4.7). Shared by the API
// (models, services, enforcement) and the SPA (labels, which actions to offer). The API is the
// only place these rules are enforced.

import { CART_MAX_LINE_QUANTITY } from './catalogue.js';

/**
 * The single store currency (ISO 4217): Bangladeshi Taka, symbol ৳, two decimals (poisha).
 * Amounts are integer minor units everywhere (ADR-004): 125000 = ৳1,250.
 *
 * Catalogue prices, variant prices and shipping fees are stored WITHOUT a currency and are read
 * in this currency. Orders and payment submissions snapshot their currency and are always shown
 * in it (orders placed while the store used USD stay USD; nothing converts them).
 */
export const STORE_CURRENCY = 'BDT';
export const STORE_CURRENCY_SYMBOL = '৳';
/** Display locale: Western digits, "৳1,250.50". */
export const STORE_LOCALE = 'en-BD';

export const CART_LIMITS = Object.freeze({
  // Distinct variants in one cart (guest bag and server cart alike).
  MAX_LINES: 20,
  // Units of one variant in one line.
  MAX_LINE_QUANTITY: CART_MAX_LINE_QUANTITY,
  // A server cart nobody touched for this long is removed (TTL index on `expiresAt`).
  TTL_DAYS: 60,
});

/**
 * Why a cart line needs attention. `blocking` problems must be fixed (by the customer) before
 * checkout; the others are information the customer must have seen.
 */
export const CART_ISSUES = Object.freeze({
  // The product or variant is no longer sold (unpublished, deleted, hidden, inactive variant).
  UNAVAILABLE: 'unavailable',
  OUT_OF_STOCK: 'out_of_stock',
  // Fewer units in stock than the line asks for.
  INSUFFICIENT_STOCK: 'insufficient_stock',
  // The current price differs from the price the customer saw when adding or last reviewing.
  PRICE_CHANGED: 'price_changed',
});

export const BLOCKING_CART_ISSUES = Object.freeze([
  CART_ISSUES.UNAVAILABLE,
  CART_ISSUES.OUT_OF_STOCK,
  CART_ISSUES.INSUFFICIENT_STOCK,
]);

/** Checkout-level problems in a quote (besides the line issues above). */
export const CHECKOUT_ISSUES = Object.freeze({
  CART_EMPTY: 'cart_empty',
  ADDRESS_REQUIRED: 'address_required',
  SHIPPING_METHOD_REQUIRED: 'shipping_method_required',
  SHIPPING_METHOD_UNAVAILABLE: 'shipping_method_unavailable',
  // Phase 8
  PAYMENT_METHOD_REQUIRED: 'payment_method_required',
  PAYMENT_METHOD_UNAVAILABLE: 'payment_method_unavailable',
});

/** Order lifecycle (docs/ARCHITECTURE.md §4.7). */
export const ORDER_STATUSES = Object.freeze({
  // Placed by the customer; stock is already deducted. Staff review it (e.g. call to confirm COD).
  PENDING: 'pending',
  CONFIRMED: 'confirmed',
  PROCESSING: 'processing',
  SHIPPED: 'shipped',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
});

const S = ORDER_STATUSES;

/**
 * Staff status changes (`POST /admin/orders/:orderNumber/status`). Cancelling has its own
 * action (it restocks), so `cancelled` is not reachable from here. `delivered` and `cancelled`
 * are final: there is no way back.
 */
export const ORDER_TRANSITIONS = Object.freeze({
  [S.PENDING]: Object.freeze([S.CONFIRMED]),
  [S.CONFIRMED]: Object.freeze([S.PROCESSING]),
  [S.PROCESSING]: Object.freeze([S.SHIPPED]),
  [S.SHIPPED]: Object.freeze([S.DELIVERED]),
  [S.DELIVERED]: Object.freeze([]),
  [S.CANCELLED]: Object.freeze([]),
});

/** Statuses staff may cancel from: everything before the parcel leaves. */
export const STAFF_CANCELLABLE_STATUSES = Object.freeze([S.PENDING, S.CONFIRMED, S.PROCESSING]);
/** Statuses customers may cancel from (business rule 6): before processing starts. */
export const CUSTOMER_CANCELLABLE_STATUSES = Object.freeze([S.PENDING, S.CONFIRMED]);

export const canTransition = (from, to) => Boolean(ORDER_TRANSITIONS[from]?.includes(to));

/**
 * Order payment state, tracked separately from the order status (docs/ARCHITECTURE.md §4.8).
 * No money moves through the shop: cash on delivery is recorded by staff, and manual prepaid
 * methods (bKash, Nagad, SSLCommerz-as-manual, Phase 8) are verified by staff from the
 * customer's submitted transaction details. Nothing ever becomes `paid` from client input.
 */
export const PAYMENT_STATUSES = Object.freeze({
  UNPAID: 'unpaid',
  // Manual methods: the customer submitted transaction details; waiting for staff.
  SUBMITTED: 'submitted',
  UNDER_REVIEW: 'under_review',
  // Staff rejected the latest submission; the customer may submit corrected details.
  REJECTED: 'rejected',
  // COD cash recorded, or a manual payment verified by staff.
  PAID: 'paid',
  // Cancelled before anything was paid: nothing is owed.
  VOIDED: 'voided',
  // Reserved: refunds are not implemented yet.
  REFUNDED: 'refunded',
});

/** The built-in cash-on-delivery method's code (configurable, never deletable). */
export const PAYMENT_METHODS = Object.freeze({ COD: 'cod' });

export const PAYMENT_METHOD_KINDS = Object.freeze({
  CASH_ON_DELIVERY: 'cash_on_delivery',
  // The customer sends money outside the shop and submits the transaction details.
  MANUAL: 'manual',
  // An automatic payment gateway (SSLCommerz). Kept in the configuration for a future
  // integration; a gateway method can only be enabled once its provider is implemented in the
  // API (none is yet), so it is never offered at checkout and never accepts submissions.
  GATEWAY: 'gateway',
});

/** Gateway providers the configuration knows about (not the ones that are integrated). */
export const PAYMENT_GATEWAY_PROVIDERS = Object.freeze({ SSLCOMMERZ: 'sslcommerz' });

export const PAYMENT_METHOD_STATUSES = Object.freeze({ ACTIVE: 'active', INACTIVE: 'inactive' });

export const PAYMENT_ACCOUNT_TYPES = Object.freeze({
  PERSONAL: 'personal',
  MERCHANT: 'merchant',
  AGENT: 'agent',
});

export const SCREENSHOT_POLICIES = Object.freeze({
  NONE: 'none',
  OPTIONAL: 'optional',
  REQUIRED: 'required',
});

/** One customer submission of transaction details (collection `paymentSubmissions`). */
export const PAYMENT_SUBMISSION_STATUSES = Object.freeze({
  SUBMITTED: 'submitted',
  UNDER_REVIEW: 'under_review',
  VERIFIED: 'verified',
  REJECTED: 'rejected',
  // The customer took it back before review started.
  WITHDRAWN: 'withdrawn',
  // The order was cancelled while the submission was open.
  CANCELLED: 'cancelled',
});

const PS = PAYMENT_SUBMISSION_STATUSES;
/** Submissions staff still have to decide on (at most one per order). */
export const OPEN_SUBMISSION_STATUSES = Object.freeze([PS.SUBMITTED, PS.UNDER_REVIEW]);

/** Order statuses in which a customer may (re)submit payment details. */
export const PAYMENT_SUBMITTABLE_ORDER_STATUSES = Object.freeze([
  S.PENDING,
  S.CONFIRMED,
  S.PROCESSING,
]);
/** Order payment statuses from which a new submission is accepted. */
export const PAYMENT_SUBMITTABLE_PAYMENT_STATUSES = Object.freeze([
  PAYMENT_STATUSES.UNPAID,
  PAYMENT_STATUSES.REJECTED,
]);

export const PAYMENT_LIMITS = Object.freeze({
  TRANSACTION_ID_MIN: 6,
  TRANSACTION_ID_MAX: 40,
  REFERENCE_MAX: 100,
  REJECTION_REASON_MAX: 300,
  INSTRUCTIONS_MAX: 1000,
  ACCOUNT_NUMBER_MAX: 40,
  MAX_METHODS: 20,
});

/**
 * Canonical form of a transaction id: uppercase, without spaces or dashes ("8n7 a-6b5" →
 * "8N7A6B5"). Used for validation, duplicate detection and search alike.
 */
export const normalizeTransactionId = (value) =>
  String(value ?? '')
    .toUpperCase()
    .replace(/[\s-]+/g, '');

export const TRANSACTION_ID_PATTERN = /^[A-Z0-9]+$/;

/** An order's payment kind (orders placed before Phase 8 have no `paymentDetails`: COD). */
export const paymentKindOf = (order) =>
  order?.paymentDetails?.kind ?? PAYMENT_METHOD_KINDS.CASH_ON_DELIVERY;

/**
 * Manual payments that were sent (submitted, under review or verified) stop online customer
 * cancellation: money may have moved, so staff handle it (they can still cancel).
 */
export const MONEY_SENT_PAYMENT_STATUSES = Object.freeze([
  PAYMENT_STATUSES.SUBMITTED,
  PAYMENT_STATUSES.UNDER_REVIEW,
  PAYMENT_STATUSES.PAID,
]);

/** Prepaid: anything but cash on delivery (manual today; a gateway if one is ever integrated). */
export const isPrepaidOrder = (order) =>
  paymentKindOf(order) !== PAYMENT_METHOD_KINDS.CASH_ON_DELIVERY;

export const customerMayCancel = (order) =>
  CUSTOMER_CANCELLABLE_STATUSES.includes(order.status) &&
  !(isPrepaidOrder(order) && MONEY_SENT_PAYMENT_STATUSES.includes(order.paymentStatus));

/** Prepaid orders ship only once the payment is verified. */
export const mayShip = (order) =>
  !isPrepaidOrder(order) || order.paymentStatus === PAYMENT_STATUSES.PAID;

/** Statuses in which staff may record that the cash of a COD order was collected. */
export const PAYMENT_RECORDABLE_STATUSES = Object.freeze([S.SHIPPED, S.DELIVERED]);

/** Who changed an order (status history, cancellation). */
export const ORDER_ACTOR_TYPES = Object.freeze({
  CUSTOMER: 'customer',
  // Someone who ordered without an account (guest checkout)
  GUEST: 'guest',
  STAFF: 'staff',
  SYSTEM: 'system',
});

export const ORDER_LIMITS = Object.freeze({
  CUSTOMER_NOTE_MAX: 500,
  DELIVERY_INSTRUCTIONS_MAX: 300,
  CANCEL_REASON_MAX: 300,
  STATUS_NOTE_MAX: 300,
  INTERNAL_NOTE_MAX: 1000,
  MAX_INTERNAL_NOTES: 100,
});

/** `ORD-YYMMDD-XXXXXX`: date + 6 random characters (no 0/O/1/I/L). See orders.number.js. */
export const ORDER_NUMBER_PATTERN = /^ORD-\d{6}-[2-9A-HJKMNP-Z]{6}$/;

export const SHIPPING_METHOD_STATUSES = Object.freeze({ ACTIVE: 'active', INACTIVE: 'inactive' });

/** Shipping fee for a subtotal: free from `freeOverAmount` (when set), otherwise `fee`. */
export const shippingFee = (method, subtotal) =>
  method.freeOverAmount !== null && method.freeOverAmount !== undefined
    ? subtotal >= method.freeOverAmount
      ? 0
      : method.fee
    : method.fee;
