import {
  ORDER_ACTOR_TYPES,
  ORDER_STATUSES,
  ORDER_TRANSITIONS,
  PAYMENT_METHODS,
  PAYMENT_RECORDABLE_STATUSES,
  PAYMENT_STATUSES,
  STAFF_CANCELLABLE_STATUSES,
  customerMayCancel,
  mayShip,
  paymentKindOf,
} from '@shop/shared/constants/commerce';
import { courierForAdmin, courierForCustomer, courierSummary } from '../courier/courier.view.js';

/**
 * Order response shapes, built field by field. Customers get their own order without internal
 * notes, staff identities, status-change notes, database ids, idempotency data or the
 * inventory bookkeeping. Staff get the full picture.
 */

const values = (map) => (map instanceof Map ? Object.fromEntries(map) : { ...(map ?? {}) });

const address = (a) => ({
  fullName: a.fullName,
  phone: a.phone,
  line1: a.line1,
  line2: a.line2 ?? null,
  area: a.area ?? null,
  city: a.city,
  state: a.state,
  postalCode: a.postalCode ?? null,
  country: a.country,
});

const item = (i) => ({
  slug: i.slug,
  sku: i.sku,
  name: i.name,
  variantLabel: i.variantLabel ?? '',
  optionValues: values(i.optionValues),
  image: i.image?.url ? { url: i.image.url, alt: i.image.alt ?? '' } : null,
  unitPrice: i.unitPrice,
  compareAtPrice: i.compareAtPrice ?? null,
  quantity: i.quantity,
  lineTotal: i.lineTotal,
});

const shipping = (m) => ({
  code: m.code,
  name: m.name,
  description: m.description ?? '',
  fee: m.fee,
  estimatedDaysMin: m.estimatedDaysMin ?? null,
  estimatedDaysMax: m.estimatedDaysMax ?? null,
});

const totals = (t) => ({
  currency: t.currency,
  subtotal: t.subtotal,
  discountTotal: t.discountTotal ?? 0,
  taxTotal: t.taxTotal ?? 0,
  shippingTotal: t.shippingTotal,
  grandTotal: t.grandTotal,
});

const itemCount = (order) => order.items.reduce((sum, i) => sum + i.quantity, 0);

/** Payment method fields shared by every order shape (Phase 8). */
const paymentOf = (order) => ({
  paymentStatus: order.paymentStatus,
  paymentMethod: order.paymentMethod,
  paymentMethodName: order.paymentDetails?.displayName ?? 'Cash on delivery',
  paymentKind: paymentKindOf(order),
});

/** Order list row (customer). */
export const toCustomerOrderSummary = (order) => ({
  orderNumber: order.orderNumber,
  status: order.status,
  ...paymentOf(order),
  placedAt: order.placedAt,
  itemCount: itemCount(order),
  grandTotal: order.totals.grandTotal,
  currency: order.totals.currency,
  preview: order.items.slice(0, 3).map((i) => ({
    name: i.name,
    image: i.image?.url ? { url: i.image.url, alt: i.image.alt ?? '' } : null,
  })),
});

/**
 * Status-only view of an account order, for tracking by order number + phone without signing
 * in (POST /orders/guest/lookup). An allowlist: no name, address, phone, email, item details,
 * prices per item, notes, actors, payment details or actions. Payment is only paid / unpaid.
 */
export const toOrderTracking = (order) => ({
  orderNumber: order.orderNumber,
  placedAt: order.placedAt,
  status: order.status,
  statusHistory: order.statusHistory.map((h) => ({ status: h.to, at: h.at })),
  itemCount: itemCount(order),
  grandTotal: order.totals.grandTotal,
  currency: order.totals.currency,
  paymentStatus: order.paymentStatus === PAYMENT_STATUSES.PAID ? 'paid' : 'unpaid',
});

// The buyer sees a guest's own actions as their own ("you"), like a customer's.
const asBuyer = (actorType) =>
  actorType === ORDER_ACTOR_TYPES.GUEST ? ORDER_ACTOR_TYPES.CUSTOMER : actorType;

/** The customer's own order. History shows who acted only as "you" / "the store". */
export const toCustomerOrder = (order) => ({
  orderNumber: order.orderNumber,
  status: order.status,
  ...paymentOf(order),
  placedAt: order.placedAt,
  items: order.items.map(item),
  itemCount: itemCount(order),
  shippingAddress: address(order.shippingAddress),
  deliveryInstructions: order.deliveryInstructions ?? '',
  shippingMethod: shipping(order.shippingMethod),
  totals: totals(order.totals),
  customerNote: order.customerNote ?? '',
  statusHistory: order.statusHistory.map((h) => ({
    from: h.from ?? null,
    to: h.to,
    by: asBuyer(h.actorType),
    at: h.at,
  })),
  cancellation: order.cancellation
    ? {
        by: asBuyer(order.cancellation.actorType),
        // A staff reason can be internal; customers see their own reason only.
        reason:
          asBuyer(order.cancellation.actorType) === ORDER_ACTOR_TYPES.CUSTOMER
            ? order.cancellation.reason
            : '',
        at: order.cancellation.at,
      }
    : null,
  canCancel: customerMayCancel(order),
  // Steadfast tracking, once the parcel was created (no internal details).
  courier: courierForCustomer(order),
});

/** Staff list row. */
export const toAdminOrderSummary = (order) => ({
  id: order._id.toString(),
  orderNumber: order.orderNumber,
  customer: {
    name: order.customer.name,
    email: order.customer.email ?? null,
    phone: order.customer.phone ?? null,
    // No account: placed with guest checkout
    isGuest: !order.user,
  },
  status: order.status,
  ...paymentOf(order),
  placedAt: order.placedAt,
  itemCount: itemCount(order),
  grandTotal: order.totals.grandTotal,
  currency: order.totals.currency,
  shippingMethod: order.shippingMethod.name,
  courier: courierSummary(order),
});

const person = (id, people) => {
  if (!id) return null;
  const p = people[id.toString()];
  return { id: id.toString(), name: p?.name ?? null, email: p?.email ?? null };
};

/** What staff may do next with this order (the API checks again on every action). */
export function allowedActions(order) {
  return {
    // A manual prepaid order is not offered "shipped" before its payment is verified.
    transitions: (ORDER_TRANSITIONS[order.status] ?? []).filter(
      (to) => to !== ORDER_STATUSES.SHIPPED || mayShip(order),
    ),
    canCancel: STAFF_CANCELLABLE_STATUSES.includes(order.status),
    canRecordPayment:
      order.paymentMethod === PAYMENT_METHODS.COD &&
      order.paymentStatus === PAYMENT_STATUSES.UNPAID &&
      PAYMENT_RECORDABLE_STATUSES.includes(order.status),
  };
}

/** Staff detail. `people`: user id → { name, email } for actors and note authors. */
export const toAdminOrder = (order, people = {}) => ({
  id: order._id.toString(),
  orderNumber: order.orderNumber,
  customer: {
    // null: a guest order (no account)
    id: order.user?.toString() ?? null,
    isGuest: !order.user,
    name: order.customer.name,
    email: order.customer.email,
    phone: order.customer.phone ?? null,
  },
  status: order.status,
  ...paymentOf(order),
  payment: {
    paidAt: order.payment?.paidAt ?? null,
    recordedBy: person(order.payment?.recordedBy, people),
    note: order.payment?.note ?? '',
    submissionId: order.payment?.submission?.toString() ?? null,
    transactionId: order.payment?.transactionId ?? null,
  },
  placedAt: order.placedAt,
  updatedAt: order.updatedAt,
  items: order.items.map((i) => ({
    ...item(i),
    productId: i.product.toString(),
    variantId: i.variantId.toString(),
  })),
  itemCount: itemCount(order),
  shippingAddress: address(order.shippingAddress),
  deliveryInstructions: order.deliveryInstructions ?? '',
  shippingMethod: shipping(order.shippingMethod),
  totals: totals(order.totals),
  customerNote: order.customerNote ?? '',
  statusHistory: order.statusHistory.map((h) => ({
    from: h.from ?? null,
    to: h.to,
    actorType: h.actorType,
    actor: person(h.actor, people),
    note: h.note ?? '',
    at: h.at,
  })),
  cancellation: order.cancellation
    ? {
        reason: order.cancellation.reason ?? '',
        actorType: order.cancellation.actorType,
        actor: person(order.cancellation.actor, people),
        at: order.cancellation.at,
      }
    : null,
  inventoryRestoredAt: order.inventoryRestoredAt ?? null,
  courier: courierForAdmin(order, (id) => person(id, people)),
  internalNotes: [...order.internalNotes].reverse().map((n) => ({
    id: n._id.toString(),
    body: n.body,
    author: person(n.author, people),
    at: n.at,
  })),
  actions: allowedActions(order),
});
