import mongoose from 'mongoose';
import {
  COURIER_LIMITS,
  COURIER_PROVIDERS,
  COURIER_SUBMISSION_STATUSES as S,
  STEADFAST_ATTENTION_STATUSES,
  STEADFAST_DELIVERED,
  courierCodAmount,
  courierProblems,
} from '@shop/shared/constants/courier';
import { ORDER_STATUSES, PAYMENT_SUBMISSION_STATUSES } from '@shop/shared/constants/commerce';
import { env } from '../../config/env.js';
import { isSteadfastConfigured } from '../../integrations/courier/steadfast.client.js';
import { PaymentSubmission } from '../payments/paymentSubmission.model.js';
import { getSteadfastSettings } from '../settings/settings.service.js';

// A send that has been "in progress" this long lost its answer (e.g. the API restarted): it is
// treated as uncertain and checked with Steadfast before anything is sent again.
export const STALE_PENDING_MS = 2 * 60 * 1000;

/** The submission status as staff should see it (a stale `pending` is `uncertain`). */
export function effectiveSubmissionStatus(courier, now = Date.now()) {
  if (!courier) return null;
  if (
    courier.submissionStatus === S.PENDING &&
    (!courier.attemptedAt || now - new Date(courier.attemptedAt).getTime() > STALE_PENDING_MS)
  ) {
    return S.UNCERTAIN;
  }
  return courier.submissionStatus;
}

/** Customer tracking link: only from STEADFAST_TRACKING_URL_TEMPLATE (never invented). */
export function trackingUrlFor(trackingCode) {
  if (!trackingCode || !env.STEADFAST_TRACKING_URL_TEMPLATE) return null;
  return env.STEADFAST_TRACKING_URL_TEMPLATE.replace(
    '{trackingCode}',
    encodeURIComponent(trackingCode),
  );
}

/** What the customer sees: only once Steadfast created the parcel. No internal details. */
export function courierForCustomer(order) {
  const c = order.courier;
  if (!c || c.submissionStatus !== S.SUBMITTED) return null;
  return {
    name: 'Steadfast',
    trackingCode: c.trackingCode ?? null,
    trackingUrl: trackingUrlFor(c.trackingCode),
    status: c.deliveryStatus ?? null,
    statusAt: c.deliveryStatusAt ?? null,
    history: (c.statusHistory ?? []).map((h) => ({ status: h.status, at: h.at })),
  };
}

/** Staff list row: enough to show the courier state. */
export function courierSummary(order) {
  const c = order.courier;
  if (!c) return null;
  return {
    submissionStatus: effectiveSubmissionStatus(c),
    deliveryStatus: c.deliveryStatus ?? null,
    trackingCode: c.trackingCode ?? null,
  };
}

/** Staff detail. `person(id)` resolves the staff member who sent it. */
export function courierForAdmin(order, person) {
  const c = order.courier;
  if (!c) return null;
  const status = c.deliveryStatus ?? null;
  return {
    provider: c.provider ?? COURIER_PROVIDERS.STEADFAST,
    submissionStatus: effectiveSubmissionStatus(c),
    consignmentId: c.consignmentId ?? null,
    trackingCode: c.trackingCode ?? null,
    trackingUrl: trackingUrlFor(c.trackingCode),
    codAmount: c.codAmount ?? null,
    attemptedAt: c.attemptedAt ?? null,
    attemptedBy: person(c.attemptedBy),
    submittedAt: c.submittedAt ?? null,
    deliveryStatus: status,
    deliveryStatusAt: c.deliveryStatusAt ?? null,
    lastSyncedAt: c.lastSyncedAt ?? null,
    history: (c.statusHistory ?? []).map((h) => ({ status: h.status, source: h.source, at: h.at })),
    lastError: c.lastError ? { message: c.lastError.message, at: c.lastError.at } : null,
    // Not a plain delivery (partial, cancelled, hold, ...), or delivered while the shop order is
    // not (e.g. it was cancelled): staff decide what to do (nothing is restocked or refunded).
    needsAttention:
      STEADFAST_ATTENTION_STATUSES.includes(status) ||
      (status === STEADFAST_DELIVERED && order.status !== ORDER_STATUSES.DELIVERED),
  };
}

/** Sum of the order's verified payment submissions (minor units). */
export async function verifiedPaidAmount(orderId, session = null) {
  const [row] = await PaymentSubmission.aggregate([
    {
      $match: {
        order: new mongoose.Types.ObjectId(String(orderId)),
        status: PAYMENT_SUBMISSION_STATUSES.VERIFIED,
      },
    },
    { $group: { _id: null, total: { $sum: '$amount' } } },
  ]).session(session);
  return row?.total ?? 0;
}

/** Whether the integration can be used: switched on (settings) and configured (env). */
export async function courierIntegrationState() {
  const settings = await getSteadfastSettings();
  return { enabled: settings.enabled, configured: isSteadfastConfigured() };
}

/**
 * What staff may do with the courier for this order (the API checks again on every action):
 * the amount Steadfast would collect, why it cannot be sent, and which buttons apply.
 */
export async function courierActionsFor(order, integration = null) {
  const state = integration ?? (await courierIntegrationState());
  const submission = effectiveSubmissionStatus(order.courier);
  const codAmount =
    submission === S.SUBMITTED
      ? (order.courier.codAmount ?? 0)
      : courierCodAmount(order, await verifiedPaidAmount(order._id));
  const problems = submission === S.SUBMITTED ? [] : courierProblems(order, codAmount);
  const lastSynced = order.courier?.lastSyncedAt ? new Date(order.courier.lastSyncedAt) : null;
  return {
    enabled: state.enabled,
    configured: state.configured,
    codAmount,
    problems,
    canSend:
      state.enabled &&
      state.configured &&
      problems.length === 0 &&
      (submission === null || submission === S.FAILED),
    canReconcile: state.configured && submission === S.UNCERTAIN,
    canRefresh: state.configured && submission === S.SUBMITTED,
    refreshAvailableAt:
      submission === S.SUBMITTED && lastSynced
        ? new Date(lastSynced.getTime() + COURIER_LIMITS.REFRESH_INTERVAL_SECONDS * 1000)
        : null,
  };
}
