import mongoose from 'mongoose';
import { AUDIT_ACTIONS, AUDIT_ACTOR_TYPES, AUDIT_TARGET_TYPES } from '@shop/shared/constants/audit';
import { INVENTORY_REASONS } from '@shop/shared/constants/catalogue';
import {
  CUSTOMER_CANCELLABLE_STATUSES,
  ORDER_ACTOR_TYPES,
  ORDER_LIMITS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_RECORDABLE_STATUSES,
  PAYMENT_STATUSES,
  STAFF_CANCELLABLE_STATUSES,
  canTransition,
  customerMayCancel,
  mayShip,
} from '@shop/shared/constants/commerce';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ApiError } from '../../lib/ApiError.js';
import { escapeRegex } from '../../lib/escapeRegex.js';
import { paginationMeta } from '../../lib/pagination.js';
import { inTransaction } from '../../lib/transaction.js';
import * as audit from '../audit/audit.service.js';
import { sendOrderDeliveredEmail } from '../notifications/notifications.service.js';
import {
  InventoryMovement,
  MOVEMENT_REFERENCE_TYPES,
} from '../inventory/inventoryMovement.model.js';
import {
  closeOpenSubmissionsForCancelledOrder,
  customerPaymentView,
} from '../payments/payments.service.js';
import { Product } from '../products/product.model.js';
import { removeSales } from '../products/productSales.service.js';
import { User } from '../users/user.model.js';
import { issueGuestKey, samePhone } from './guestAccess.js';
import { Order } from './order.model.js';
import {
  toAdminOrder,
  toAdminOrderSummary,
  toCustomerOrder,
  toCustomerOrderSummary,
  toOrderTracking,
} from './orders.dto.js';
import { courierActionsFor } from '../courier/courier.view.js';

/**
 * Order lifecycle (Phase 7, docs/ARCHITECTURE.md §4.7). Every change is a conditional update on
 * the status the change was decided from, so two staff members (or a customer and a staff
 * member) acting at once cannot both succeed: the second gets 409 ORDER_STATE_CONFLICT.
 * Cancelling restores the order's stock exactly once (`inventoryRestoredAt`), in the same
 * transaction as the status change, its inventory movements and its audit entry.
 *
 * Customer functions always filter by the signed-in customer's id; another customer's order
 * number is a 404, exactly like a number that does not exist.
 */

const orderNotFound = () => ApiError.notFound(ERROR_CODES.ORDER_NOT_FOUND, 'Order not found');
const stateConflict = () =>
  ApiError.conflict(
    ERROR_CODES.ORDER_STATE_CONFLICT,
    'This order was changed by someone else. Reload it and try again.',
  );
const target = (id) => ({ targetType: AUDIT_TARGET_TYPES.ORDER, targetId: id });

// ---------------------------------------------------------------------------------------------
// Customer

export async function listCustomerOrders(userId, { page, limit, status }) {
  const filter = { user: userId };
  if (status) filter.status = status;
  const [orders, total] = await Promise.all([
    Order.find(filter, {
      items: 1,
      orderNumber: 1,
      status: 1,
      paymentStatus: 1,
      // Phase 8: the list shows the payment method and its state.
      paymentMethod: 1,
      paymentDetails: 1,
      placedAt: 1,
      totals: 1,
    })
      .sort({ placedAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Order.countDocuments(filter),
  ]);
  return {
    orders: orders.map(toCustomerOrderSummary),
    meta: paginationMeta({ page, limit, total }),
  };
}

export async function getCustomerOrder(userId, orderNumber) {
  const order = await Order.findOne({ user: userId, orderNumber }).lean();
  if (!order) throw orderNotFound();
  return { ...toCustomerOrder(order), payment: await customerPaymentView(order) };
}

// ---------------------------------------------------------------------------------------------
// Cancellation (customer and staff)

/**
 * Puts every line's units back on its variant, with one movement each (reason `cancellation`).
 * A variant removed since the order was placed cannot be restocked; it is reported instead.
 */
async function restoreStock(order, session) {
  const restocked = [];
  const notRestocked = [];
  const movements = [];
  const now = new Date();
  for (const item of order.items) {
    const updated = await Product.findOneAndUpdate(
      { _id: item.product, 'variants._id': item.variantId },
      {
        $inc: { 'variants.$.stock': item.quantity, totalStock: item.quantity },
        $set: { 'variants.$.updatedAt': now },
      },
      { session, returnDocument: 'after', projection: { 'variants._id': 1, 'variants.stock': 1 } },
    );
    if (!updated) {
      notRestocked.push({ sku: item.sku, quantity: item.quantity });
      continue;
    }
    restocked.push({ sku: item.sku, quantity: item.quantity });
    movements.push({
      product: item.product,
      variantId: item.variantId,
      sku: item.sku,
      delta: item.quantity,
      stockAfter: updated.variants.find((v) => v._id.equals(item.variantId)).stock,
      reason: INVENTORY_REASONS.CANCELLATION,
      reference: { type: MOVEMENT_REFERENCE_TYPES.ORDER, id: order._id },
      actor: null,
      note: `Order ${order.orderNumber} cancelled`,
    });
  }
  if (movements.length) await InventoryMovement.insertMany(movements, { session });
  return { restocked, notRestocked };
}

/**
 * The cancel transaction. `filter` finds the order (scoped to the customer for customers);
 * `allowed` are the statuses this actor may cancel from.
 */
async function cancel({ filter, allowed, actorType, principal, reason, context }) {
  return inTransaction(async (session) => {
    const order = await Order.findOne(filter).session(session).lean();
    if (!order) throw orderNotFound();
    if (order.status === ORDER_STATUSES.CANCELLED) {
      throw ApiError.conflict(ERROR_CODES.ORDER_NOT_CANCELLABLE, 'This order is already cancelled');
    }
    const buyer = actorType === ORDER_ACTOR_TYPES.CUSTOMER || actorType === ORDER_ACTOR_TYPES.GUEST;
    if (buyer && allowed.includes(order.status)) {
      if (!customerMayCancel(order)) {
        throw ApiError.conflict(
          ERROR_CODES.ORDER_NOT_CANCELLABLE,
          'You have sent a payment for this order, so it cannot be cancelled online. Contact us and we will sort it out.',
        );
      }
    }
    if (!allowed.includes(order.status)) {
      throw ApiError.conflict(
        ERROR_CODES.ORDER_NOT_CANCELLABLE,
        buyer
          ? 'This order can no longer be cancelled online. Contact us for help.'
          : `A ${order.status} order cannot be cancelled`,
      );
    }
    const now = new Date();
    const updated = await Order.findOneAndUpdate(
      { _id: order._id, status: order.status, inventoryRestoredAt: null },
      {
        $set: {
          status: ORDER_STATUSES.CANCELLED,
          cancellation: { reason: reason ?? '', actorType, actor: principal?.id ?? null, at: now },
          inventoryRestoredAt: now,
          // Nothing was paid (or a submission was still open or rejected): nothing is owed.
          // A paid order stays `paid`: the refund is handled outside the shop for now.
          ...(order.paymentStatus !== PAYMENT_STATUSES.PAID && {
            paymentStatus: PAYMENT_STATUSES.VOIDED,
          }),
        },
        $push: {
          statusHistory: {
            from: order.status,
            to: ORDER_STATUSES.CANCELLED,
            actorType,
            actor: principal?.id ?? null,
            note: reason ?? '',
            at: now,
          },
        },
      },
      { session, returnDocument: 'after' },
    ).lean();
    if (!updated) throw stateConflict();
    const { restocked, notRestocked } = await restoreStock(order, session);
    // Only reached once per order (the conditional update above): never counted off twice.
    await removeSales(order.items, session);
    await closeOpenSubmissionsForCancelledOrder(
      order._id,
      { id: principal?.id ?? null, actorType },
      session,
    );
    await audit.record(
      {
        action: AUDIT_ACTIONS.ORDER_CANCELLED,
        // A guest has no account: recorded as anonymous.
        ...(principal ? { actor: principal } : { actorType: AUDIT_ACTOR_TYPES.ANONYMOUS }),
        ...target(order._id),
        metadata: {
          orderNumber: order.orderNumber,
          from: order.status,
          by: actorType,
          reason: reason ?? '',
          restocked,
          notRestocked,
        },
        context,
      },
      { session },
    );
    return updated;
  });
}

/** POST /orders/:orderNumber/cancel: only the customer's own order, only before processing. */
export async function cancelByCustomer(principal, orderNumber, { reason } = {}, context = null) {
  const order = await cancel({
    filter: { user: principal.id, orderNumber },
    allowed: CUSTOMER_CANCELLABLE_STATUSES,
    actorType: ORDER_ACTOR_TYPES.CUSTOMER,
    principal,
    reason,
    context,
  });
  return { ...toCustomerOrder(order), payment: await customerPaymentView(order) };
}

// ---------------------------------------------------------------------------------------------
// Guest orders (no account). The key was checked by `guestOrderAccess` (orders/guestAccess.js).

/** GET /orders/guest/:orderNumber: the order a guest opened with its key. */
export async function getGuestOrder(order) {
  return { ...toCustomerOrder(order), payment: await customerPaymentView(order) };
}

/** POST /orders/guest/:orderNumber/cancel: same rules as a customer's cancellation. */
export async function cancelByGuest(order, { reason } = {}, context = null) {
  const updated = await cancel({
    filter: { _id: order._id, user: null },
    allowed: CUSTOMER_CANCELLABLE_STATUSES,
    actorType: ORDER_ACTOR_TYPES.GUEST,
    principal: null,
    reason,
    context,
  });
  return { ...toCustomerOrder(updated), payment: await customerPaymentView(updated) };
}

/**
 * POST /orders/guest/lookup: an order by its number and the phone it was placed with (the
 * contact or the delivery phone). Rate limited per IP (routes).
 * - A guest order (no account): the full order and a new private key (`access: 'full'`).
 * - An account order: only its status (`toOrderTracking`, `access: 'status'`), no key: the
 *   full order and every action need the customer's session.
 * Anything that does not match (unknown number, another phone) is the same 404.
 */
export async function lookupGuestOrder({ orderNumber, phone }) {
  const order = await Order.findOne({ orderNumber }).lean();
  if (
    !order ||
    ![order.customer?.phone, order.shippingAddress?.phone].some((p) => samePhone(p, phone))
  ) {
    throw orderNotFound();
  }
  if (order.user !== null) return { access: 'status', tracking: toOrderTracking(order) };
  const key = await issueGuestKey(order._id);
  return { access: 'full', order: await getGuestOrder(order), key };
}

// ---------------------------------------------------------------------------------------------
// Staff

async function peopleFor(order) {
  const ids = new Set();
  for (const h of order.statusHistory) if (h.actor) ids.add(h.actor.toString());
  for (const n of order.internalNotes) ids.add(n.author.toString());
  if (order.cancellation?.actor) ids.add(order.cancellation.actor.toString());
  if (order.payment?.recordedBy) ids.add(order.payment.recordedBy.toString());
  if (order.courier?.attemptedBy) ids.add(order.courier.attemptedBy.toString());
  if (!ids.size) return {};
  const users = await User.find(
    { _id: mongoose.trusted({ $in: [...ids].map((id) => new mongoose.Types.ObjectId(id)) }) },
    { name: 1, email: 1 },
  ).lean();
  return Object.fromEntries(users.map((u) => [u._id.toString(), u]));
}

// Staff detail plus what can be done with the courier (Steadfast) for this order.
const adminView = async (order) => ({
  ...toAdminOrder(order, await peopleFor(order)),
  courierActions: await courierActionsFor(order),
});

const SORTS = {
  '-placedAt': { placedAt: -1, _id: -1 },
  placedAt: { placedAt: 1, _id: 1 },
  '-grandTotal': { 'totals.grandTotal': -1, _id: -1 },
  grandTotal: { 'totals.grandTotal': 1, _id: 1 },
};

/**
 * GET /admin/orders. `q`: an order number (or its beginning) or a customer's email (or its
 * beginning); both are anchored, case-normalised prefix matches that use an index.
 * `from`/`to`: placement dates (UTC days, inclusive).
 */
export async function listOrders({ page, limit, q, status, paymentStatus, from, to, sort }) {
  const filter = {};
  if (status) filter.status = status;
  if (paymentStatus) filter.paymentStatus = paymentStatus;
  if (from || to) {
    const range = {};
    if (from) range.$gte = new Date(`${from}T00:00:00.000Z`);
    if (to) range.$lt = new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 24 * 3600 * 1000);
    filter.placedAt = mongoose.trusted(range);
  }
  if (q) {
    const prefix = (text) => mongoose.trusted({ $regex: `^${escapeRegex(text)}` });
    filter.$or = /^ord-/i.test(q)
      ? [{ orderNumber: prefix(q.toUpperCase()) }]
      : [{ 'customer.email': prefix(q.toLowerCase()) }, { orderNumber: prefix(q.toUpperCase()) }];
  }
  const [orders, total] = await Promise.all([
    Order.find(filter, {
      orderNumber: 1,
      user: 1,
      customer: 1,
      status: 1,
      paymentStatus: 1,
      paymentMethod: 1,
      paymentDetails: 1,
      placedAt: 1,
      totals: 1,
      'items.quantity': 1,
      'shippingMethod.name': 1,
      'courier.submissionStatus': 1,
      'courier.attemptedAt': 1,
      'courier.deliveryStatus': 1,
      'courier.trackingCode': 1,
    })
      .sort(SORTS[sort])
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Order.countDocuments(filter),
  ]);
  return { orders: orders.map(toAdminOrderSummary), meta: paginationMeta({ page, limit, total }) };
}

async function loadOrder(orderId, session = null) {
  const order = await Order.findById(orderId).session(session).lean();
  if (!order) throw orderNotFound();
  return order;
}

export async function getOrder(orderId) {
  return adminView(await loadOrder(orderId));
}

const DATE_FIELDS = {
  [ORDER_STATUSES.CONFIRMED]: 'confirmedAt',
  [ORDER_STATUSES.SHIPPED]: 'shippedAt',
  [ORDER_STATUSES.DELIVERED]: 'deliveredAt',
};

/** POST /admin/orders/:orderId/status. Only the transitions of the state machine. */
export async function changeStatus(actor, orderId, { status, note }, context = null) {
  const order = await inTransaction(async (session) => {
    const current = await loadOrder(orderId, session);
    if (!canTransition(current.status, status)) {
      throw ApiError.conflict(
        ERROR_CODES.INVALID_STATUS_TRANSITION,
        `A ${current.status} order cannot become ${status}`,
      );
    }
    if (status === ORDER_STATUSES.SHIPPED && !mayShip(current)) {
      throw ApiError.conflict(
        ERROR_CODES.PAYMENT_STATE_CONFLICT,
        'Verify the payment before shipping this order (it was paid by a manual method).',
      );
    }
    const now = new Date();
    const updated = await Order.findOneAndUpdate(
      { _id: current._id, status: current.status },
      {
        $set: { status, ...(DATE_FIELDS[status] && { [DATE_FIELDS[status]]: now }) },
        $push: {
          statusHistory: {
            from: current.status,
            to: status,
            actorType: ORDER_ACTOR_TYPES.STAFF,
            actor: actor.id,
            note: note ?? '',
            at: now,
          },
        },
      },
      { session, returnDocument: 'after' },
    ).lean();
    if (!updated) throw stateConflict();
    await audit.record(
      {
        action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED,
        actor,
        ...target(current._id),
        metadata: {
          orderNumber: current.orderNumber,
          before: { status: current.status },
          after: { status },
          note: note ?? '',
        },
        context,
      },
      { session },
    );
    return updated;
  });
  // Only the change that moved the order into `delivered` gets here with that status (the
  // update above is conditional on the previous status, and delivered is final): one email.
  if (order.status === ORDER_STATUSES.DELIVERED) sendOrderDeliveredEmail(order);
  return adminView(order);
}

/** POST /admin/orders/:orderId/cancel (needs `order:cancel`). */
export async function cancelByStaff(actor, orderId, { reason }, context = null) {
  const order = await cancel({
    filter: { _id: orderId },
    allowed: STAFF_CANCELLABLE_STATUSES,
    actorType: ORDER_ACTOR_TYPES.STAFF,
    principal: actor,
    reason,
    context,
  });
  return adminView(order);
}

/**
 * POST /admin/orders/:orderId/payment: staff record that the cash of a COD order was
 * collected. No money moves through the shop: this only records what happened.
 */
export async function recordPayment(actor, orderId, { note }, context = null) {
  const order = await inTransaction(async (session) => {
    const current = await loadOrder(orderId, session);
    if (current.paymentMethod !== PAYMENT_METHODS.COD) {
      throw ApiError.conflict(
        ERROR_CODES.PAYMENT_STATE_CONFLICT,
        'Only cash-on-delivery payments are recorded by hand',
      );
    }
    if (current.paymentStatus !== PAYMENT_STATUSES.UNPAID) {
      throw ApiError.conflict(
        ERROR_CODES.PAYMENT_STATE_CONFLICT,
        `The payment is already ${current.paymentStatus}`,
      );
    }
    if (!PAYMENT_RECORDABLE_STATUSES.includes(current.status)) {
      throw ApiError.conflict(
        ERROR_CODES.PAYMENT_STATE_CONFLICT,
        'Record the payment once the order has shipped',
      );
    }
    const now = new Date();
    const updated = await Order.findOneAndUpdate(
      {
        _id: current._id,
        status: current.status,
        paymentStatus: PAYMENT_STATUSES.UNPAID,
      },
      {
        $set: {
          paymentStatus: PAYMENT_STATUSES.PAID,
          payment: { paidAt: now, recordedBy: actor.id, note: note ?? '' },
        },
      },
      { session, returnDocument: 'after' },
    ).lean();
    if (!updated) throw stateConflict();
    await audit.record(
      {
        action: AUDIT_ACTIONS.ORDER_PAYMENT_RECORDED,
        actor,
        ...target(current._id),
        metadata: {
          orderNumber: current.orderNumber,
          paymentMethod: current.paymentMethod,
          amount: current.totals.grandTotal,
          currency: current.totals.currency,
          before: { paymentStatus: current.paymentStatus },
          after: { paymentStatus: PAYMENT_STATUSES.PAID },
        },
        context,
      },
      { session },
    );
    return updated;
  });
  return adminView(order);
}

/** POST /admin/orders/:orderId/notes: internal, never shown to the customer. */
export async function addNote(actor, orderId, { body }, context = null) {
  const order = await inTransaction(async (session) => {
    const current = await loadOrder(orderId, session);
    const updated = await Order.findOneAndUpdate(
      {
        _id: current._id,
        [`internalNotes.${ORDER_LIMITS.MAX_INTERNAL_NOTES - 1}`]: mongoose.trusted({
          $exists: false,
        }),
      },
      { $push: { internalNotes: { body, author: actor.id, at: new Date() } } },
      { session, returnDocument: 'after' },
    ).lean();
    if (!updated) {
      throw ApiError.conflict(
        ERROR_CODES.ORDER_NOTE_LIMIT_REACHED,
        `An order can have at most ${ORDER_LIMITS.MAX_INTERNAL_NOTES} notes`,
      );
    }
    // The note itself can mention personal details: the audit entry records only its length.
    await audit.record(
      {
        action: AUDIT_ACTIONS.ORDER_NOTE_ADDED,
        actor,
        ...target(current._id),
        metadata: { orderNumber: current.orderNumber, length: body.length },
        context,
      },
      { session },
    );
    return updated;
  });
  return adminView(order);
}
