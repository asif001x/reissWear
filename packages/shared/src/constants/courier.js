import { ORDER_STATUSES, PAYMENT_STATUSES, STORE_CURRENCY, mayShip } from './commerce.js';

/**
 * Courier integration (Steadfast). Endpoints, fields and statuses follow Steadfast's published
 * Postman documentation ("SteadFast API Documentation", base https://portal.packzy.com/api/v1).
 * See docs/COURIER_STEADFAST.md for what is and is not documented by Steadfast.
 */
export const COURIER_PROVIDERS = Object.freeze({ STEADFAST: 'steadfast' });

/** Our side of sending an order to the courier (order.courier.submissionStatus). */
export const COURIER_SUBMISSION_STATUSES = Object.freeze({
  // A request is being sent now (claimed atomically, so it is sent once).
  PENDING: 'pending',
  // Steadfast created the consignment.
  SUBMITTED: 'submitted',
  // Steadfast refused it (nothing was created): it can be sent again after fixing the problem.
  FAILED: 'failed',
  // No clear answer (timeout, network error, server error): the consignment may exist. It is
  // never resent blindly; "Check with Steadfast" looks it up by invoice first.
  UNCERTAIN: 'uncertain',
});

/**
 * Delivery statuses Steadfast reports (`delivery_status` of GET /status_by_cid/{id}, `status`
 * of a created consignment). Labels for the known values; any other value is kept as reported
 * and shown as it is (never guessed). Only `delivered` changes the shop order (Shipped →
 * Delivered); every other outcome is recorded on the courier information only.
 */
export const STEADFAST_STATUS_LABELS = Object.freeze({
  in_review: 'In review',
  pending: 'Pending',
  hold: 'On hold',
  delivered_approval_pending: 'Delivered (awaiting Steadfast approval)',
  partial_delivered_approval_pending: 'Partially delivered (awaiting Steadfast approval)',
  cancelled_approval_pending: 'Cancelled (awaiting Steadfast approval)',
  unknown_approval_pending: 'Unknown (awaiting Steadfast approval)',
  delivered: 'Delivered',
  partial_delivered: 'Partially delivered',
  cancelled: 'Cancelled',
  unknown: 'Unknown',
});

export const steadfastStatusLabel = (status) =>
  STEADFAST_STATUS_LABELS[status] ?? (status ? `Other (${status})` : '—');

/** The only courier status that moves the shop order (Shipped → Delivered). */
export const STEADFAST_DELIVERED = 'delivered';

/** Outcomes staff should look at: not a full delivery, or something Steadfast flags. */
export const STEADFAST_ATTENTION_STATUSES = Object.freeze([
  'partial_delivered',
  'partial_delivered_approval_pending',
  'cancelled',
  'cancelled_approval_pending',
  'hold',
  'unknown',
  'unknown_approval_pending',
]);

/** A status value as Steadfast sends it: lowercase words joined by underscores. */
export const COURIER_STATUS_PATTERN = /^[a-z][a-z_]{0,63}$/;

/** Order statuses from which an order may be sent to the courier. */
export const COURIER_ELIGIBLE_ORDER_STATUSES = Object.freeze([
  ORDER_STATUSES.CONFIRMED,
  ORDER_STATUSES.PROCESSING,
  ORDER_STATUSES.SHIPPED,
]);

export const COURIER_LIMITS = Object.freeze({
  // POST /create_order/bulk-order: "We accept 500 data at a time" (Steadfast's documentation).
  PROVIDER_BULK_MAX: 500,
  // One admin bulk action (one page of the order list at most).
  ADMIN_BULK_MAX: 100,
  // Manual "Refresh status": at most once per order in this many seconds.
  REFRESH_INTERVAL_SECONDS: 30,
  ITEM_DESCRIPTION_MAX: 200,
  NOTE_MAX: 300,
});

/**
 * A Bangladeshi mobile number in the form Steadfast takes (01XXXXXXXXX), or null.
 * Accepts +880 / 880 / 0 prefixes with spaces, dashes, dots or brackets.
 */
export function normalizeBdMobile(value) {
  if (typeof value !== 'string') return null;
  let digits = value.replace(/[\s\-().]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (digits.startsWith('880')) digits = `0${digits.slice(3)}`;
  return /^01[3-9]\d{8}$/.test(digits) ? digits : null;
}

/** The delivery address as one line: address, area, district/city, division, postcode. */
export function courierAddressLine(address) {
  if (!address) return '';
  const parts = [address.line1, address.line2, address.area, address.city, address.state]
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean);
  const unique = parts.filter(
    (p, i) => parts.findIndex((q) => q.toLowerCase() === p.toLowerCase()) === i,
  );
  const line = unique.join(', ');
  return address.postalCode ? `${line} ${String(address.postalCode).trim()}`.trim() : line;
}

/**
 * Amount the courier collects (minor units). Source of truth: the order total and the payment
 * records. Paid → 0. Otherwise the total minus what was verified as paid (the shop has no
 * partial payments today, so that is the whole total; the subtraction keeps any future partial
 * payment from being collected twice). The delivery charge is part of the total once.
 */
export function courierCodAmount(order, verifiedPaid = 0) {
  if (order.paymentStatus === PAYMENT_STATUSES.PAID) return 0;
  return Math.max(0, order.totals.grandTotal - Math.max(0, verifiedPaid));
}

/**
 * Why an order cannot be sent to the courier (empty: it can). `codAmount` from
 * courierCodAmount. Each problem: { code, message } for staff.
 */
export function courierProblems(order, codAmount) {
  const problems = [];
  const add = (code, message) => problems.push({ code, message });
  if (!COURIER_ELIGIBLE_ORDER_STATUSES.includes(order.status)) {
    add('order_status', `A ${order.status} order cannot be sent (confirm it first).`);
  }
  if ([PAYMENT_STATUSES.VOIDED, PAYMENT_STATUSES.REFUNDED].includes(order.paymentStatus)) {
    add('payment_status', `The payment is ${order.paymentStatus}.`);
  } else if (!mayShip(order)) {
    add('payment_unverified', 'Verify the payment first (it was paid by a manual method).');
  }
  if (order.totals?.currency !== STORE_CURRENCY) {
    add('currency', `Steadfast collects ${STORE_CURRENCY} only.`);
  }
  if (!Number.isInteger(codAmount / 100)) {
    add('cod_amount', 'The amount to collect has paisa; Steadfast amounts are whole taka.');
  }
  const a = order.shippingAddress;
  if (a?.country !== 'BD') add('country', 'Steadfast delivers in Bangladesh only.');
  if (!String(a?.fullName ?? '').trim()) add('name', 'The delivery name is missing.');
  if (!normalizeBdMobile(a?.phone ?? '') && !normalizeBdMobile(order.customer?.phone ?? '')) {
    add('phone', 'No valid Bangladeshi mobile number (01XXXXXXXXX).');
  }
  if (!String(a?.line1 ?? '').trim()) add('address', 'The delivery address is missing.');
  if (!order.items?.length) add('items', 'The order has no items.');
  return problems;
}
