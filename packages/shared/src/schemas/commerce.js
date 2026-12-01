import { z } from 'zod';
import {
  CART_LIMITS,
  ORDER_LIMITS,
  ORDER_NUMBER_PATTERN,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  SHIPPING_METHOD_STATUSES,
} from '../constants/commerce.js';
import { addressFields, phone } from './account.js';
import { sku, slug } from './catalogue.js';
import { email, money, objectId, paginationQuery } from './common.js';

// Cart, checkout and order contracts (Phases 5–7, docs/API_DOCUMENTATION.md §7–8, §10). Strict
// objects: a client can name what it wants (product slug, SKU, quantity, address, shipping
// method) but never send a price, total, stock level, status or payment state.

const quantity = z.coerce
  .number({ error: 'Enter a quantity' })
  .int('Quantity must be a whole number')
  .min(1, 'Quantity must be at least 1')
  .max(CART_LIMITS.MAX_LINE_QUANTITY, `At most ${CART_LIMITS.MAX_LINE_QUANTITY} per item`);

/** One variant, named by its public identifiers: the product slug and the variant SKU. */
export const cartItemBody = z.strictObject({ slug, sku, quantity });

export const cartItemParams = z.strictObject({ itemId: objectId });

export const cartQuantityBody = z.strictObject({ quantity });

const cartLines = z
  .array(cartItemBody)
  .max(CART_LIMITS.MAX_LINES, `At most ${CART_LIMITS.MAX_LINES} items`);

/** Guest bag lines to price (POST /cart/price) or to merge after sign-in (POST /cart/merge). */
export const cartLinesBody = z.strictObject({ items: cartLines });

// ---------------------------------------------------------------------------------------------
// Checkout

const text = (max) => z.string().trim().max(max, `Must be at most ${max} characters`);

/** A saved address of the signed-in customer, or a new one typed at checkout. */
export const checkoutAddress = z.union([
  z.strictObject({ addressId: objectId }),
  z.strictObject(addressFields),
]);

export const shippingMethodCode = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(40)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and hyphens');

/** POST /checkout/quote. Both parts are optional so the page can quote step by step. */
/** A payment method code from the quote. Never a price or a status. */
const paymentMethodChoice = z
  .string()
  .trim()
  .toLowerCase()
  .max(40)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Choose a payment method');

/**
 * The delivery country before the address is complete (ISO 3166-1 alpha-2): the quote then
 * lists that country's delivery options, so the page can offer them first.
 */
const quoteCountry = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'Use a two-letter country code');

export const checkoutQuoteBody = z.strictObject({
  address: checkoutAddress.optional(),
  country: quoteCountry.optional(),
  shippingMethod: shippingMethodCode.optional(),
  paymentMethod: paymentMethodChoice.optional(),
});

/**
 * POST /orders (with an `Idempotency-Key` header). `expectedTotal` is the grand total the
 * customer reviewed: if the server's total differs, no order is placed (409 PRICE_CHANGED).
 * It is a check, never a price: the order always uses the server's figures.
 */
export const placeOrderBody = z.strictObject({
  address: checkoutAddress,
  shippingMethod: shippingMethodCode,
  expectedTotal: money,
  deliveryInstructions: text(ORDER_LIMITS.DELIVERY_INSTRUCTIONS_MAX).optional(),
  customerNote: text(ORDER_LIMITS.CUSTOMER_NOTE_MAX).optional(),
  // Only for a new address: also add it to the customer's address book.
  saveAddress: z.boolean().optional(),
  // Default: cash on delivery (when it is available).
  paymentMethod: paymentMethodChoice.optional(),
});

// ---------------------------------------------------------------------------------------------
// Orders

export const orderNumber = z
  .string()
  .trim()
  .toUpperCase()
  .regex(ORDER_NUMBER_PATTERN, 'Invalid order number');

/** Customer routes name an order by its number. */
export const orderNumberParams = z.strictObject({ orderNumber });

// ---------------------------------------------------------------------------------------------
// Guest checkout (no account): the bag lines come with the request, the contact details come
// from the delivery address (name, phone) plus an optional email. Never a price or a total.

/** The guest bag at checkout: at least one line, one line per variant. */
const guestLines = cartLines
  .min(1, 'Your bag is empty')
  .refine((lines) => new Set(lines.map((l) => l.sku)).size === lines.length, {
    message: 'Each item can only appear once',
  });

/** Optional email of a guest: empty or a valid address. */
const guestEmail = z.union([z.literal(''), email]).optional();

/** POST /checkout/guest/quote. Like the customer quote, with the bag lines. */
export const guestQuoteBody = z.strictObject({
  items: guestLines,
  address: z.strictObject(addressFields).optional(),
  country: quoteCountry.optional(),
  shippingMethod: shippingMethodCode.optional(),
  paymentMethod: paymentMethodChoice.optional(),
});

/** POST /orders/guest (with an `Idempotency-Key` header). A new address only. */
export const guestOrderBody = z.strictObject({
  items: guestLines,
  address: z.strictObject(addressFields),
  email: guestEmail,
  shippingMethod: shippingMethodCode,
  expectedTotal: money,
  deliveryInstructions: text(ORDER_LIMITS.DELIVERY_INSTRUCTIONS_MAX).optional(),
  customerNote: text(ORDER_LIMITS.CUSTOMER_NOTE_MAX).optional(),
  paymentMethod: paymentMethodChoice.optional(),
});

/** POST /orders/guest/lookup: find a guest order by its number and the phone it was placed with. */
export const guestOrderLookupBody = z.strictObject({ orderNumber, phone });

/** The private access key of a guest order (header `X-Order-Key`): 32 random bytes, base64url. */
export const guestOrderKey = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'This order link is invalid');
/** Admin routes use the order id, like the rest of the admin API. */
export const orderIdParams = z.strictObject({ orderId: objectId });

const orderStatus = z.enum(Object.values(ORDER_STATUSES));

export const customerOrderListQuery = paginationQuery.extend({
  status: orderStatus.optional(),
});

const reason = (label) =>
  z.string().trim().max(ORDER_LIMITS.CANCEL_REASON_MAX, `${label} must be at most 300 characters`);

export const customerCancelBody = z.strictObject({ reason: reason('Reason').optional() });

export const ADMIN_ORDER_SORTS = Object.freeze([
  '-placedAt',
  'placedAt',
  '-grandTotal',
  'grandTotal',
]);

const day = z.iso.date('Use a date like 2026-11-29');

export const adminOrderListQuery = paginationQuery
  .extend({
    // Order number (or its start), or the customer's email.
    q: z.string().trim().min(1).max(100).optional(),
    status: orderStatus.optional(),
    paymentStatus: z.enum(Object.values(PAYMENT_STATUSES)).optional(),
    from: day.optional(),
    to: day.optional(),
    sort: z.enum(ADMIN_ORDER_SORTS).default('-placedAt'),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: '"From" must not be after "to"',
    path: ['from'],
  });

/** Staff status change. Cancelling is a separate action (it restocks). */
export const orderStatusBody = z.strictObject({
  status: orderStatus.exclude([ORDER_STATUSES.PENDING, ORDER_STATUSES.CANCELLED]),
  note: text(ORDER_LIMITS.STATUS_NOTE_MAX).optional(),
});

export const staffCancelBody = z.strictObject({
  reason: reason('Reason').min(3, 'Give a reason (at least 3 characters)'),
});

export const orderNoteBody = z.strictObject({
  body: z
    .string()
    .trim()
    .min(1, 'Write a note')
    .max(
      ORDER_LIMITS.INTERNAL_NOTE_MAX,
      `Notes are at most ${ORDER_LIMITS.INTERNAL_NOTE_MAX} characters`,
    ),
});

/** Record a cash-on-delivery payment as received. */
export const orderPaymentBody = z.strictObject({
  status: z.literal(PAYMENT_STATUSES.PAID),
  note: text(ORDER_LIMITS.STATUS_NOTE_MAX).optional(),
});

// ---------------------------------------------------------------------------------------------
// Shipping methods (admin)

export const shippingMethodIdParams = z.strictObject({ methodId: objectId });

const days = z.number().int().min(0).max(90);
const countryCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'Use two-letter country codes (e.g. US)');

const shippingMethodFields = {
  code: shippingMethodCode,
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(60),
  description: text(200).optional(),
  fee: money,
  // null: never free. Otherwise orders whose subtotal reaches this amount ship free.
  freeOverAmount: money.nullable().optional(),
  // Empty: every country.
  countries: z.array(countryCode).max(250).optional(),
  estimatedDaysMin: days.nullable().optional(),
  estimatedDaysMax: days.nullable().optional(),
  status: z.enum(Object.values(SHIPPING_METHOD_STATUSES)).optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
};

const daysInOrder = (body, ctx) => {
  if (
    typeof body.estimatedDaysMin === 'number' &&
    typeof body.estimatedDaysMax === 'number' &&
    body.estimatedDaysMin > body.estimatedDaysMax
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['estimatedDaysMax'],
      message: 'The latest estimate cannot be before the earliest',
    });
  }
};

export const shippingMethodCreateBody = z
  .strictObject(shippingMethodFields)
  .superRefine(daysInOrder);

export const shippingMethodUpdateBody = z
  .strictObject(shippingMethodFields)
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Change at least one field')
  .superRefine(daysInOrder);
