import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import {
  AUDIT_ACTIONS,
  AUDIT_ACTOR_TYPES,
  AUDIT_OUTCOMES,
  AUDIT_TARGET_TYPES,
} from '@shop/shared/constants/audit';
import { ORDER_ACTOR_TYPES, ORDER_STATUSES, canTransition } from '@shop/shared/constants/commerce';
import {
  COURIER_ELIGIBLE_ORDER_STATUSES,
  COURIER_LIMITS,
  COURIER_PROVIDERS,
  COURIER_STATUS_PATTERN,
  COURIER_SUBMISSION_STATUSES as S,
  STEADFAST_DELIVERED,
  courierAddressLine,
  courierCodAmount,
  courierProblems,
  normalizeBdMobile,
} from '@shop/shared/constants/courier';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import * as steadfast from '../../integrations/courier/steadfast.client.js';
import { ApiError } from '../../lib/ApiError.js';
import { inTransaction } from '../../lib/transaction.js';
import * as audit from '../audit/audit.service.js';
import { sendOrderDeliveredEmail } from '../notifications/notifications.service.js';
import { Order } from '../orders/order.model.js';
import { getOrder } from '../orders/orders.service.js';
import { getSteadfastSettings, saveSteadfastCheck } from '../settings/settings.service.js';
import {
  courierIntegrationState,
  effectiveSubmissionStatus,
  verifiedPaidAmount,
} from './courier.view.js';

/**
 * Steadfast courier (docs/COURIER_STEADFAST.md): send orders (one or many), keep their
 * delivery status in sync (webhook trigger + Steadfast's status API, manual refresh), and the
 * admin's connection check. Every change is audited; credentials never leave the client module.
 *
 * Duplicate prevention: an order is claimed atomically (`courier.submissionStatus: pending`
 * with a fresh `attemptId`) before anything is sent, so concurrent clicks or bulk + single
 * cannot both send it. A clear refusal frees it (`failed`); no clear answer (timeout, 5xx,
 * "invoice already exists") makes it `uncertain`: it is never resent blindly, staff "Check with
 * Steadfast" (GET /trackings_by_invoice) first.
 */

const target = (id) => ({ targetType: AUDIT_TARGET_TYPES.ORDER, targetId: id });
const orderNotFound = () => ApiError.notFound(ERROR_CODES.ORDER_NOT_FOUND, 'Order not found');
const WEBHOOK_PATH = '/api/v1/webhooks/steadfast';
// A webhook lock older than this (the API stopped mid-way) is taken over.
const WEBHOOK_LOCK_STALE_MS = 30 * 1000;

const DUPLICATE_INVOICE = /invoice.*(exist|duplicate|already)|already.*invoice/i;

/** A provider error → what it means for the order (`failed`: nothing created). */
function outcomeOf(err) {
  if (err instanceof steadfast.SteadfastError && err.kind === 'rejected') {
    return DUPLICATE_INVOICE.test(err.providerMessage ?? '') ? S.UNCERTAIN : S.FAILED;
  }
  return S.UNCERTAIN;
}

/** Short message for staff (never credentials or headers). */
function describe(err, outcome) {
  if (!(err instanceof steadfast.SteadfastError))
    return 'Unexpected error while contacting Steadfast.';
  if (outcome === S.UNCERTAIN && err.kind === 'rejected') {
    return `Steadfast says this invoice already exists (${err.providerMessage}). Use "Check with Steadfast".`;
  }
  if (outcome === S.UNCERTAIN) {
    return `${err.message}. The parcel may have been created: use "Check with Steadfast" before sending again.`;
  }
  const status = err.httpStatus ? ` (HTTP ${err.httpStatus})` : '';
  if (err.httpStatus === 401 || err.httpStatus === 403) {
    return `Steadfast refused the API credentials or the account${status}.`;
  }
  return `Steadfast refused the order${status}${err.providerMessage ? `: ${err.providerMessage}` : '.'}`;
}

function toApiError(err) {
  if (err instanceof ApiError) return err;
  if (err instanceof steadfast.SteadfastError) {
    if (err.kind === 'not_configured') return notConfigured();
    const outcome = outcomeOf(err);
    return outcome === S.FAILED
      ? new ApiError(422, ERROR_CODES.COURIER_REJECTED, describe(err, outcome))
      : new ApiError(502, ERROR_CODES.COURIER_UNAVAILABLE, describe(err, outcome));
  }
  return err;
}

const notConfigured = () =>
  new ApiError(
    503,
    ERROR_CODES.COURIER_NOT_CONFIGURED,
    'Steadfast is not configured on the server (STEADFAST_API_KEY / STEADFAST_SECRET_KEY).',
  );

async function requireReady() {
  const state = await courierIntegrationState();
  if (!state.configured) throw notConfigured();
  if (!state.enabled) {
    throw ApiError.conflict(
      ERROR_CODES.COURIER_DISABLED,
      'The Steadfast integration is turned off (Settings → Courier).',
    );
  }
}

/** The request Steadfast receives (POST /create_order fields from its documentation). */
function consignmentFor(order, codAmount) {
  const a = order.shippingAddress;
  const phone = normalizeBdMobile(a.phone ?? '') ?? normalizeBdMobile(order.customer?.phone ?? '');
  const other = normalizeBdMobile(order.customer?.phone ?? '');
  const items = order.items
    .map((i) => `${i.name}${i.variantLabel ? ` (${i.variantLabel})` : ''} x${i.quantity}`)
    .join(', ')
    .slice(0, COURIER_LIMITS.ITEM_DESCRIPTION_MAX);
  const note = String(order.deliveryInstructions ?? '')
    .trim()
    .slice(0, COURIER_LIMITS.NOTE_MAX);
  return {
    invoice: order.orderNumber,
    recipient_name: a.fullName.trim(),
    recipient_phone: phone,
    ...(other && other !== phone && { alternative_phone: other }),
    recipient_address: courierAddressLine(a),
    // Steadfast amounts are taka; the shop stores minor units.
    cod_amount: codAmount / 100,
    item_description: items,
    ...(note && { note }),
  };
}

/** Why an order already sent (or being sent) cannot be sent again. */
function alreadyHandled(courier) {
  const status = effectiveSubmissionStatus(courier);
  if (status === S.SUBMITTED) {
    return ApiError.conflict(
      ERROR_CODES.COURIER_ALREADY_SUBMITTED,
      `This order is already with Steadfast (consignment ${courier.consignmentId}).`,
    );
  }
  if (status === S.PENDING) {
    return ApiError.conflict(
      ERROR_CODES.COURIER_SUBMISSION_IN_PROGRESS,
      'This order is being sent to Steadfast right now.',
    );
  }
  if (status === S.UNCERTAIN) {
    return ApiError.conflict(
      ERROR_CODES.COURIER_SUBMISSION_UNCERTAIN,
      'The last send got no clear answer. Use "Check with Steadfast" before sending again.',
    );
  }
  return null;
}

/** Claims the order for one send (atomic): null if it is not free or no longer eligible. */
async function claim(order, codAmount, actor) {
  const attemptId = randomUUID();
  const now = new Date();
  const claimed = await Order.findOneAndUpdate(
    {
      _id: order._id,
      status: mongoose.trusted({ $in: COURIER_ELIGIBLE_ORDER_STATUSES }),
      $or: [{ courier: null }, { 'courier.submissionStatus': S.FAILED }],
    },
    {
      $set: {
        courier: {
          provider: COURIER_PROVIDERS.STEADFAST,
          submissionStatus: S.PENDING,
          attemptId,
          attemptedAt: now,
          attemptedBy: actor.id,
          codAmount,
          consignmentId: null,
          trackingCode: null,
          submittedAt: null,
          deliveryStatus: null,
          deliveryStatusAt: null,
          lastSyncedAt: null,
          statusHistory: [],
          lastError: null,
        },
      },
    },
    { returnDocument: 'after' },
  ).lean();
  return claimed ? { order: claimed, attemptId } : null;
}

const validStatus = (value) =>
  typeof value === 'string' && COURIER_STATUS_PATTERN.test(value) ? value : null;

/**
 * Steadfast created the consignment: store it and move the order to Shipped through the usual
 * steps (confirmed → processing → shipped; each one recorded), in one transaction.
 */
async function recordSuccess(orderId, attemptId, consignment, { actor, context, source, bulk }) {
  return inTransaction(async (session) => {
    const current = await Order.findOne({ _id: orderId, 'courier.attemptId': attemptId })
      .session(session)
      .lean();
    if (!current) throw new Error('Courier attempt was replaced');
    const now = new Date();
    const consignmentId = String(consignment.consignment_id);
    const trackingCode =
      typeof consignment.tracking_code === 'string' && consignment.tracking_code
        ? consignment.tracking_code.slice(0, 60)
        : null;
    const status = validStatus(consignment.status);

    // Shipped is reached one legal step at a time (the state machine is not bypassed).
    const steps = [];
    let at = current.status;
    while (at !== ORDER_STATUSES.SHIPPED) {
      const next =
        at === ORDER_STATUSES.CONFIRMED ? ORDER_STATUSES.PROCESSING : ORDER_STATUSES.SHIPPED;
      if (!canTransition(at, next)) break;
      steps.push({ from: at, to: next });
      at = next;
    }
    const note = `Sent to Steadfast (consignment ${consignmentId})`;
    const set = {
      'courier.submissionStatus': S.SUBMITTED,
      'courier.consignmentId': consignmentId,
      'courier.trackingCode': trackingCode,
      'courier.submittedAt': now,
      'courier.lastSyncedAt': status ? now : null,
      'courier.deliveryStatus': status,
      'courier.deliveryStatusAt': status ? now : null,
      'courier.lastError': null,
      ...(steps.length && { status: at }),
      ...(steps.some((s) => s.to === ORDER_STATUSES.SHIPPED) && { shippedAt: now }),
    };
    const push = {
      ...(status && { 'courier.statusHistory': { status, source, at: now } }),
      ...(steps.length && {
        statusHistory: {
          $each: steps.map((s) => ({
            ...s,
            actorType: ORDER_ACTOR_TYPES.STAFF,
            actor: actor.id,
            note,
            at: now,
          })),
        },
      }),
    };
    const updated = await Order.findOneAndUpdate(
      { _id: orderId, 'courier.attemptId': attemptId, status: current.status },
      { $set: set, ...(Object.keys(push).length && { $push: push }) },
      { session, returnDocument: 'after' },
    ).lean();
    if (!updated) throw new Error('Order changed while recording the consignment');

    await audit.record(
      {
        action: AUDIT_ACTIONS.COURIER_SUBMITTED,
        actor,
        ...target(orderId),
        metadata: {
          orderNumber: current.orderNumber,
          provider: COURIER_PROVIDERS.STEADFAST,
          consignmentId,
          trackingCode,
          codAmount: current.courier.codAmount,
          source,
          bulk: Boolean(bulk),
        },
        context,
      },
      { session },
    );
    for (const step of steps) {
      await audit.record(
        {
          action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED,
          actor,
          ...target(orderId),
          metadata: {
            orderNumber: current.orderNumber,
            before: { status: step.from },
            after: { status: step.to },
            note,
          },
          context,
        },
        { session },
      );
    }
    return updated;
  });
}

/** No consignment: `failed` (may be sent again) or `uncertain` (check first). Audited. */
async function recordFailure(order, attemptId, err, { actor, context, bulk }) {
  const outcome = outcomeOf(err);
  const message = describe(err, outcome);
  await inTransaction(async (session) => {
    const updated = await Order.findOneAndUpdate(
      { _id: order._id, 'courier.attemptId': attemptId },
      {
        $set: {
          'courier.submissionStatus': outcome,
          'courier.lastError': {
            code: outcome === S.FAILED ? 'rejected' : 'no_clear_answer',
            message: message.slice(0, 400),
            at: new Date(),
          },
        },
      },
      { session },
    );
    if (!updated) return;
    await audit.record(
      {
        action: AUDIT_ACTIONS.COURIER_SUBMISSION_FAILED,
        actor,
        outcome: AUDIT_OUTCOMES.FAILURE,
        ...target(order._id),
        metadata: {
          orderNumber: order.orderNumber,
          provider: COURIER_PROVIDERS.STEADFAST,
          result: outcome,
          httpStatus: err?.httpStatus ?? null,
          reason: message.slice(0, 300),
          bulk: Boolean(bulk),
        },
        context,
      },
      { session },
    );
  });
  return { outcome, message };
}

async function loadOrder(orderId) {
  const order = await Order.findById(orderId).lean();
  if (!order) throw orderNotFound();
  return order;
}

/** POST /admin/orders/:orderId/courier/send (order:update): one order to Steadfast. */
export async function sendOrder(actor, orderId, context = null) {
  await requireReady();
  const order = await loadOrder(orderId);
  const handled = alreadyHandled(order.courier);
  if (handled) throw handled;
  const codAmount = courierCodAmount(order, await verifiedPaidAmount(order._id));
  const problems = courierProblems(order, codAmount);
  if (problems.length) {
    throw ApiError.conflict(
      ERROR_CODES.COURIER_NOT_ELIGIBLE,
      'This order cannot be sent to Steadfast yet.',
      problems.map((p) => ({ path: p.code, message: p.message })),
    );
  }
  const claimed = await claim(order, codAmount, actor);
  if (!claimed) {
    const again = await loadOrder(orderId);
    throw (
      alreadyHandled(again.courier) ??
      ApiError.conflict(ERROR_CODES.ORDER_STATE_CONFLICT, 'This order was changed. Reload it.')
    );
  }
  let consignment;
  try {
    consignment = await steadfast.createOrder(consignmentFor(claimed.order, codAmount));
  } catch (err) {
    await recordFailure(claimed.order, claimed.attemptId, err, { actor, context });
    throw toApiError(err);
  }
  await recordSuccess(orderId, claimed.attemptId, consignment, {
    actor,
    context,
    source: 'submission',
  });
  return getOrder(orderId);
}

/** Parses a bulk entry's `error` (a JSON-encoded list, a list or a string) into text. */
function bulkErrorText(error) {
  if (!error) return '';
  let value = error;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return value.slice(0, 300);
    }
  }
  if (Array.isArray(value))
    return value
      .filter((v) => typeof v === 'string')
      .join(', ')
      .slice(0, 300);
  return typeof value === 'string' ? value.slice(0, 300) : '';
}

/**
 * POST /admin/courier/steadfast/bulk (order:update): each order is checked and claimed on its
 * own; the claimed ones go to Steadfast's bulk endpoint (≤ 500 per call). Every order gets its
 * own result: submitted, failed (nothing created), uncertain (check first) or skipped (why).
 */
export async function sendBulk(actor, orderIds, context = null) {
  await requireReady();
  const orders = await Order.find({
    _id: mongoose.trusted({ $in: orderIds.map((id) => new mongoose.Types.ObjectId(id)) }),
  }).lean();
  const byId = new Map(orders.map((o) => [o._id.toString(), o]));
  const results = [];
  const claimed = [];
  for (const id of orderIds) {
    const order = byId.get(id);
    if (!order) {
      results.push({
        orderId: id,
        orderNumber: null,
        outcome: 'skipped',
        reason: 'Order not found.',
      });
      continue;
    }
    const base = { orderId: id, orderNumber: order.orderNumber };
    const handled = alreadyHandled(order.courier);
    if (handled) {
      results.push({ ...base, outcome: 'skipped', reason: handled.message });
      continue;
    }
    const codAmount = courierCodAmount(order, await verifiedPaidAmount(order._id));
    const problems = courierProblems(order, codAmount);
    if (problems.length) {
      results.push({
        ...base,
        outcome: 'skipped',
        reason: problems.map((p) => p.message).join(' '),
      });
      continue;
    }
    const claim_ = await claim(order, codAmount, actor);
    if (!claim_) {
      results.push({ ...base, outcome: 'skipped', reason: 'It was changed or sent meanwhile.' });
      continue;
    }
    claimed.push({ ...claim_, codAmount, base });
  }

  for (let i = 0; i < claimed.length; i += COURIER_LIMITS.PROVIDER_BULK_MAX) {
    const batch = claimed.slice(i, i + COURIER_LIMITS.PROVIDER_BULK_MAX);
    let entries;
    try {
      entries = await steadfast.createBulkOrders(
        batch.map((c) => consignmentFor(c.order, c.codAmount)),
      );
    } catch (err) {
      for (const c of batch) {
        const { outcome, message } = await recordFailure(c.order, c.attemptId, err, {
          actor,
          context,
          bulk: true,
        });
        results.push({ ...c.base, outcome, reason: message });
      }
      continue;
    }
    const byInvoice = new Map(
      entries.filter((e) => e && typeof e.invoice === 'string').map((e) => [e.invoice, e]),
    );
    for (const c of batch) {
      const entry = byInvoice.get(c.order.orderNumber);
      if (entry && entry.consignment_id !== null && entry.consignment_id !== undefined) {
        try {
          const updated = await recordSuccess(c.order._id, c.attemptId, entry, {
            actor,
            context,
            source: 'submission',
            bulk: true,
          });
          results.push({
            ...c.base,
            outcome: 'submitted',
            consignmentId: updated.courier.consignmentId,
            trackingCode: updated.courier.trackingCode,
          });
        } catch (err) {
          logger.error(
            { err, orderNumber: c.order.orderNumber },
            'courier: could not record consignment',
          );
          const failure = new steadfast.SteadfastError(
            'unavailable',
            'The consignment could not be recorded',
          );
          const { outcome, message } = await recordFailure(c.order, c.attemptId, failure, {
            actor,
            context,
            bulk: true,
          });
          results.push({ ...c.base, outcome, reason: message });
        }
        continue;
      }
      const text = bulkErrorText(entry?.error);
      const err = entry
        ? new steadfast.SteadfastError('rejected', 'Steadfast refused the order', {
            httpStatus: 200,
            providerMessage: text || 'no reason given',
          })
        : new steadfast.SteadfastError('unavailable', 'Steadfast did not report on this order');
      const { outcome, message } = await recordFailure(c.order, c.attemptId, err, {
        actor,
        context,
        bulk: true,
      });
      results.push({ ...c.base, outcome, reason: message });
    }
  }

  const count = (outcome) => results.filter((r) => r.outcome === outcome).length;
  const summary = {
    requested: orderIds.length,
    submitted: count('submitted'),
    failed: count('failed'),
    uncertain: count('uncertain'),
    skipped: count('skipped'),
  };
  await audit.record({
    action: AUDIT_ACTIONS.COURIER_BULK_SUBMITTED,
    actor,
    outcome:
      summary.submitted === summary.requested ? AUDIT_OUTCOMES.SUCCESS : AUDIT_OUTCOMES.FAILURE,
    metadata: {
      provider: COURIER_PROVIDERS.STEADFAST,
      ...summary,
      orderNumbers: results
        .filter((r) => r.orderNumber)
        .map((r) => `${r.orderNumber}:${r.outcome}`),
    },
    context,
  });
  // Original order of the request.
  const position = new Map(orderIds.map((id, index) => [id, index]));
  results.sort((a, b) => position.get(a.orderId) - position.get(b.orderId));
  return { summary, results };
}

/**
 * POST /admin/orders/:orderId/courier/reconcile (order:update): after an uncertain send, asks
 * Steadfast for the invoice's tracking events (GET /trackings_by_invoice). Found: the
 * consignment is recorded (as if the send had answered). An empty list: nothing was created,
 * the order can be sent again. No clear answer: it stays uncertain.
 */
export async function reconcileOrder(actor, orderId, context = null) {
  if (!steadfast.isSteadfastConfigured()) throw notConfigured();
  const order = await loadOrder(orderId);
  if (effectiveSubmissionStatus(order.courier) !== S.UNCERTAIN) {
    throw ApiError.conflict(
      ERROR_CODES.COURIER_NOT_SUBMITTED,
      'Only an order whose send got no clear answer can be checked.',
    );
  }
  let events;
  try {
    events = await steadfast.trackingsByInvoice(order.orderNumber);
  } catch (err) {
    throw toApiError(
      err instanceof steadfast.SteadfastError && err.kind === 'rejected'
        ? new steadfast.SteadfastError('unavailable', 'Steadfast could not look up the invoice', {
            httpStatus: err.httpStatus,
          })
        : err,
    );
  }
  const found = events.find(
    (e) => e && e.consignment_id !== null && e.consignment_id !== undefined,
  );
  // The attempt is re-marked so the result is recorded against it, even if it went stale.
  const attemptId = order.courier.attemptId;
  if (found) {
    await recordSuccess(
      orderId,
      attemptId,
      { consignment_id: found.consignment_id, tracking_code: null, status: null },
      { actor, context, source: 'reconcile' },
    );
  } else {
    await Order.updateOne(
      { _id: orderId, 'courier.attemptId': attemptId },
      {
        $set: {
          'courier.submissionStatus': S.FAILED,
          'courier.lastError': {
            code: 'not_at_steadfast',
            message: 'Steadfast has no parcel for this invoice. It can be sent again.',
            at: new Date(),
          },
        },
      },
    );
  }
  await audit.record({
    action: AUDIT_ACTIONS.COURIER_RECONCILED,
    actor,
    ...target(orderId),
    metadata: {
      orderNumber: order.orderNumber,
      found: Boolean(found),
      consignmentId: found ? String(found.consignment_id) : null,
    },
    context,
  });
  if (found) {
    // Best effort: the current delivery status (the parcel is recorded either way).
    try {
      const status = await steadfast.statusByConsignmentId(String(found.consignment_id));
      await applyCourierStatus(orderId, status, { source: 'reconcile', actor, context });
    } catch (err) {
      logger.warn(
        { err: { message: err.message }, orderNumber: order.orderNumber },
        'courier: status after reconcile failed',
      );
    }
  }
  return getOrder(orderId);
}

/**
 * Records a delivery status Steadfast reported (from its status API, never from a webhook
 * body). Same status again: only the sync time changes (idempotent). `delivered` moves a
 * Shipped order to Delivered (the state machine's own step); every other status is recorded on
 * the courier information only: no cancellation, restock, refund or payment change.
 */
export async function applyCourierStatus(
  orderId,
  rawStatus,
  { source, actor = null, context = null },
) {
  const status = validStatus(rawStatus);
  if (!status) {
    throw new steadfast.SteadfastError(
      'unavailable',
      'Steadfast sent a status in an unknown format',
    );
  }
  const result = await inTransaction(async (session) => {
    const current = await Order.findById(orderId).session(session).lean();
    if (!current?.courier) throw orderNotFound();
    const before = current.courier.deliveryStatus ?? null;
    const now = new Date();
    const changed = status !== before;
    const set = { 'courier.lastSyncedAt': now };
    const push = {};
    let delivered = false;
    if (changed) {
      set['courier.deliveryStatus'] = status;
      set['courier.deliveryStatusAt'] = now;
      push['courier.statusHistory'] = { status, source, at: now };
      if (
        status === STEADFAST_DELIVERED &&
        canTransition(current.status, ORDER_STATUSES.DELIVERED)
      ) {
        delivered = true;
        set.status = ORDER_STATUSES.DELIVERED;
        set.deliveredAt = now;
        push.statusHistory = {
          from: current.status,
          to: ORDER_STATUSES.DELIVERED,
          actorType: actor ? ORDER_ACTOR_TYPES.STAFF : ORDER_ACTOR_TYPES.SYSTEM,
          actor: actor?.id ?? null,
          note: 'Delivered (reported by Steadfast)',
          at: now,
        };
      }
    }
    const updated = await Order.findOneAndUpdate(
      { _id: orderId, 'courier.deliveryStatus': before, status: current.status },
      { $set: set, ...(changed && { $push: push }) },
      { session, returnDocument: 'after' },
    ).lean();
    if (!updated)
      throw ApiError.conflict(
        ERROR_CODES.ORDER_STATE_CONFLICT,
        'The order changed meanwhile. Try again.',
      );
    if (changed) {
      const who = actor ? { actor } : { actorType: AUDIT_ACTOR_TYPES.SYSTEM };
      await audit.record(
        {
          action: AUDIT_ACTIONS.COURIER_STATUS_UPDATED,
          ...who,
          ...target(orderId),
          metadata: {
            orderNumber: current.orderNumber,
            consignmentId: current.courier.consignmentId,
            before,
            after: status,
            source,
            orderDelivered: delivered,
          },
          context,
        },
        { session },
      );
      if (delivered) {
        await audit.record(
          {
            action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED,
            ...who,
            ...target(orderId),
            metadata: {
              orderNumber: current.orderNumber,
              before: { status: current.status },
              after: { status: ORDER_STATUSES.DELIVERED },
              note: 'Delivered (reported by Steadfast)',
            },
            context,
          },
          { session },
        );
      }
    }
    return { updated, changed, delivered };
  });
  if (result.delivered) sendOrderDeliveredEmail(result.updated);
  return result;
}

/**
 * POST /admin/orders/:orderId/courier/refresh (order:update): the current status from
 * GET /status_by_cid. At most once per order every REFRESH_INTERVAL_SECONDS (claimed
 * atomically, so parallel clicks make one request).
 */
export async function refreshOrder(actor, orderId, context = null) {
  if (!steadfast.isSteadfastConfigured()) throw notConfigured();
  const order = await loadOrder(orderId);
  if (effectiveSubmissionStatus(order.courier) !== S.SUBMITTED || !order.courier.consignmentId) {
    throw ApiError.conflict(ERROR_CODES.COURIER_NOT_SUBMITTED, 'This order is not with Steadfast.');
  }
  const now = new Date();
  const interval = COURIER_LIMITS.REFRESH_INTERVAL_SECONDS * 1000;
  const claimed = await Order.findOneAndUpdate(
    {
      _id: orderId,
      $or: [
        { 'courier.lastSyncedAt': null },
        { 'courier.lastSyncedAt': mongoose.trusted({ $lte: new Date(now.getTime() - interval) }) },
      ],
    },
    { $set: { 'courier.lastSyncedAt': now } },
  );
  if (!claimed) {
    const wait = Math.max(
      1,
      Math.ceil((new Date(order.courier.lastSyncedAt).getTime() + interval - now.getTime()) / 1000),
    );
    throw new ApiError(
      429,
      ERROR_CODES.COURIER_REFRESH_TOO_SOON,
      `The status was checked moments ago. Try again in ${wait} seconds.`,
    );
  }
  let status;
  try {
    status = await steadfast.statusByConsignmentId(order.courier.consignmentId);
  } catch (err) {
    throw toApiError(
      err instanceof steadfast.SteadfastError
        ? new steadfast.SteadfastError('unavailable', 'Steadfast did not give the status', {
            httpStatus: err.httpStatus,
          })
        : err,
    );
  }
  await applyCourierStatus(orderId, status, { source: 'refresh', actor, context });
  return getOrder(orderId);
}

/**
 * POST /api/v1/webhooks/steadfast (already authenticated by its token). The body is only a
 * trigger: its `consignment_id` names the parcel, and the status is then read from Steadfast's
 * status API, so a replayed or altered body cannot set a status Steadfast did not report.
 *
 * - Unknown parcel: ignored (200).
 * - Concurrent repeats: one status lookup (a lock on the order, `courier.webhookLockedAt`;
 *   a lock older than WEBHOOK_LOCK_STALE_MS is taken over). Later repeats look again, which is
 *   harmless: the same status changes nothing (no history, audit, email or order change).
 * - Any failure after the lock (lookup failed, unusable status, order changed meanwhile):
 *   503 so Steadfast retries; the lock is released, so the retry is not taken for a duplicate.
 * @returns {Promise<'updated' | 'unchanged' | 'ignored' | 'duplicate'>}
 */
export async function handleWebhook(consignmentId, context = null) {
  const order = await Order.findOne(
    { 'courier.consignmentId': consignmentId },
    { _id: 1, orderNumber: 1 },
  ).lean();
  if (!order) {
    logger.info({ consignmentId }, 'courier webhook: unknown consignment ignored');
    return 'ignored';
  }
  const lockedAt = new Date();
  const claimed = await Order.findOneAndUpdate(
    {
      _id: order._id,
      $or: [
        // null also matches orders sent before this field existed.
        { 'courier.webhookLockedAt': null },
        {
          'courier.webhookLockedAt': mongoose.trusted({
            $lte: new Date(lockedAt.getTime() - WEBHOOK_LOCK_STALE_MS),
          }),
        },
      ],
    },
    { $set: { 'courier.webhookLockedAt': lockedAt } },
  );
  if (!claimed) return 'duplicate';
  const release = (extra = {}) =>
    Order.updateOne(
      { _id: order._id, 'courier.webhookLockedAt': lockedAt },
      { $set: { 'courier.webhookLockedAt': null, ...extra } },
    );
  try {
    let status;
    try {
      status = await steadfast.statusByConsignmentId(consignmentId);
    } catch (err) {
      logger.warn(
        { consignmentId, kind: err?.kind, httpStatus: err?.httpStatus },
        'courier webhook: status lookup failed',
      );
      throw err;
    }
    const { changed } = await applyCourierStatus(order._id, status, { source: 'webhook', context });
    await release({ 'courier.lastWebhookAt': new Date() });
    return changed ? 'updated' : 'unchanged';
  } catch (err) {
    await release();
    if (!(err instanceof steadfast.SteadfastError)) {
      logger.warn(
        { consignmentId, code: err?.code },
        'courier webhook: could not record the status',
      );
    }
    // 503: Steadfast retries the webhook later.
    throw new ApiError(503, ERROR_CODES.COURIER_UNAVAILABLE, 'Status lookup failed; retry later');
  }
}

/** GET /admin/orders/:orderId/courier/fraud-check (order:read): Steadfast's phone history. */
export async function fraudCheck(orderId) {
  if (!steadfast.isSteadfastConfigured()) throw notConfigured();
  const order = await loadOrder(orderId);
  const phone =
    normalizeBdMobile(order.shippingAddress?.phone ?? '') ??
    normalizeBdMobile(order.customer?.phone ?? '');
  if (!phone) {
    throw ApiError.conflict(
      ERROR_CODES.COURIER_NOT_ELIGIBLE,
      'The order has no valid Bangladeshi mobile number.',
    );
  }
  try {
    const result = await steadfast.fraudCheck(phone);
    return { phone, source: 'Steadfast', checkedAt: new Date(), ...result };
  } catch (err) {
    throw toApiError(
      err instanceof steadfast.SteadfastError
        ? new steadfast.SteadfastError('unavailable', 'Steadfast did not give the phone history', {
            httpStatus: err.httpStatus,
          })
        : err,
    );
  }
}

/** GET /admin/courier/steadfast (settings:read): integration state for the settings page. */
export async function integrationStatus() {
  const settings = await getSteadfastSettings();
  return {
    enabled: settings.enabled,
    configured: steadfast.isSteadfastConfigured(),
    webhookConfigured: Boolean(env.STEADFAST_WEBHOOK_TOKEN),
    trackingLinks: Boolean(env.STEADFAST_TRACKING_URL_TEMPLATE),
    baseUrl: env.STEADFAST_BASE_URL,
    webhookPath: WEBHOOK_PATH,
    lastCheck: settings.lastCheck,
  };
}

/**
 * POST /admin/courier/steadfast/verify (settings:update): calls GET /get_balance with the
 * server's credentials. The result (never the credentials) is kept as the last check and
 * audited.
 */
export async function verifyConnection(actor, context = null) {
  if (!steadfast.isSteadfastConfigured()) throw notConfigured();
  let balance = null;
  let check;
  try {
    balance = await steadfast.getBalance();
    check = { at: new Date(), ok: true, message: 'Connected to Steadfast.' };
  } catch (err) {
    const status = err?.httpStatus ? ` (HTTP ${err.httpStatus})` : '';
    const message =
      err?.httpStatus === 401 || err?.httpStatus === 403
        ? `Steadfast refused the API key or secret key${status}.`
        : `${err?.message ?? 'Steadfast could not be reached'}${status}.`;
    check = { at: new Date(), ok: false, message: message.slice(0, 300) };
  }
  await saveSteadfastCheck(check);
  await audit.record({
    action: AUDIT_ACTIONS.COURIER_CONNECTION_VERIFIED,
    actor,
    outcome: check.ok ? AUDIT_OUTCOMES.SUCCESS : AUDIT_OUTCOMES.FAILURE,
    metadata: { provider: COURIER_PROVIDERS.STEADFAST, ok: check.ok, message: check.message },
    context,
  });
  return { ...(await integrationStatus()), balance };
}
