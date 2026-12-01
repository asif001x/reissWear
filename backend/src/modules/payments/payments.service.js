import mongoose from 'mongoose';
import { AUDIT_ACTIONS, AUDIT_ACTOR_TYPES, AUDIT_TARGET_TYPES } from '@shop/shared/constants/audit';
import {
  OPEN_SUBMISSION_STATUSES,
  ORDER_ACTOR_TYPES,
  ORDER_STATUSES,
  PAYMENT_METHOD_KINDS,
  PAYMENT_STATUSES,
  PAYMENT_SUBMISSION_STATUSES,
  PAYMENT_SUBMITTABLE_ORDER_STATUSES,
  PAYMENT_SUBMITTABLE_PAYMENT_STATUSES,
  SCREENSHOT_POLICIES,
  STORE_CURRENCY,
} from '@shop/shared/constants/commerce';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { logger } from '../../config/logger.js';
import { getPrivateStorage } from '../../integrations/storage/index.js';
import { PRESIGNED_URL_TTL_SECONDS } from '../../integrations/storage/s3.provider.js';
import { ApiError } from '../../lib/ApiError.js';
import { escapeRegex } from '../../lib/escapeRegex.js';
import { paginationMeta } from '../../lib/pagination.js';
import { inTransaction } from '../../lib/transaction.js';
import * as audit from '../audit/audit.service.js';
import { processImage } from '../media/imageProcessing.js';
import { Order } from '../orders/order.model.js';
import { User } from '../users/user.model.js';
import { PaymentSubmission } from './paymentSubmission.model.js';
import { findAvailableMethod, toCheckoutPaymentMethod } from './paymentMethods.service.js';

/**
 * Manual payment submission and verification (Phase 8, docs/ARCHITECTURE.md §4.8).
 *
 * Nothing here moves money or talks to bKash, Nagad or SSLCommerz. A customer who paid outside
 * the shop submits the transaction details; staff compare them with the receiving account and
 * approve or reject. Guarantees:
 * - The amount is always the order's grand total, read from the order (never client input),
 *   in the store currency (BDT): bKash and Nagad only move taka, so an order snapshotted in
 *   another currency (placed before the store switched to BDT) never takes a submission.
 * - Customers can only reach their own orders (filtered by user id: another customer's order
 *   number is a 404).
 * - Every state change is a conditional update on the state it was decided from, inside a
 *   transaction with its audit entry: two staff approving at once → one 200, one 409; approval
 *   never runs twice and never touches stock.
 * - Unique partial indexes: one open submission per order, one claim per transaction id and
 *   method (rejected submissions release theirs).
 * - Screenshots live in the private store and are streamed only after the same access checks.
 */

const SUB = PAYMENT_SUBMISSION_STATUSES;
const PAY = PAYMENT_STATUSES;
const target = (id) => ({ targetType: AUDIT_TARGET_TYPES.PAYMENT, targetId: id });
const trusted = (op) => mongoose.trusted(op);
const kindOf = (order) => order.paymentDetails?.kind ?? PAYMENT_METHOD_KINDS.CASH_ON_DELIVERY;
const isManual = (order) => kindOf(order) === PAYMENT_METHOD_KINDS.MANUAL;
const inStoreCurrency = (order) => order.totals?.currency === STORE_CURRENCY;

const orderNotFound = () => ApiError.notFound(ERROR_CODES.ORDER_NOT_FOUND, 'Order not found');
const paymentNotFound = () =>
  ApiError.notFound(ERROR_CODES.PAYMENT_NOT_FOUND, 'Payment submission not found');
const notAllowed = (message) =>
  ApiError.conflict(ERROR_CODES.PAYMENT_SUBMISSION_NOT_ALLOWED, message);
const stateConflict = (message) =>
  ApiError.conflict(
    ERROR_CODES.PAYMENT_STATE_CONFLICT,
    message ?? 'This payment was changed by someone else. Reload it and try again.',
  );
const fieldError = (path, message) =>
  ApiError.badRequest(ERROR_CODES.VALIDATION_ERROR, message, [{ path, message }]);

// ---------------------------------------------------------------------------------------------
// Views

const iso = (d) => (d ? new Date(d).toISOString() : null);

/** What the customer sees of one submission: no staff identities or staff notes. */
export const toCustomerSubmission = (s) => ({
  id: s._id.toString(),
  attempt: s.attempt,
  method: {
    code: s.method.code,
    displayName: s.method.displayName,
    accountNumber: s.method.accountNumber,
    accountType: s.method.accountType,
  },
  amount: s.amount,
  currency: s.currency,
  transactionId: s.transactionId,
  senderPhone: s.senderPhone,
  reference: s.reference,
  hasScreenshot: Boolean(s.screenshot),
  status: s.status,
  submittedAt: iso(s.submittedAt),
  decidedAt: iso(s.decidedAt),
  rejectionReason: s.status === SUB.REJECTED ? s.rejectionReason : '',
});

const person = (id, people) => {
  if (!id) return null;
  const u = people[id.toString()];
  return { id: id.toString(), name: u?.name ?? 'Former staff member', email: u?.email ?? null };
};

async function peopleFor(submissions) {
  const ids = new Set();
  for (const s of submissions) {
    for (const h of s.statusHistory ?? []) if (h.actor) ids.add(h.actor.toString());
    if (s.decidedBy) ids.add(s.decidedBy.toString());
    if (s.reviewStartedBy) ids.add(s.reviewStartedBy.toString());
  }
  if (!ids.size) return {};
  const users = await User.find(
    { _id: trusted({ $in: [...ids].map((id) => new mongoose.Types.ObjectId(id)) }) },
    { name: 1, email: 1 },
  ).lean();
  return Object.fromEntries(users.map((u) => [u._id.toString(), u]));
}

export const toAdminSubmissionSummary = (s) => ({
  id: s._id.toString(),
  orderId: s.order.toString(),
  orderNumber: s.orderNumber,
  customer: {
    id: s.user?.toString() ?? null,
    isGuest: !s.user,
    name: s.customer.name,
    email: s.customer.email ?? null,
  },
  method: { code: s.method.code, displayName: s.method.displayName },
  amount: s.amount,
  currency: s.currency,
  transactionId: s.transactionId,
  senderPhone: s.senderPhone,
  status: s.status,
  attempt: s.attempt,
  hasScreenshot: Boolean(s.screenshot),
  submittedAt: iso(s.submittedAt),
  decidedAt: iso(s.decidedAt),
});

const toAdminSubmission = (s, people) => ({
  ...toAdminSubmissionSummary(s),
  method: { ...s.method, methodId: s.method.methodId.toString() },
  reference: s.reference,
  screenshot: s.screenshot
    ? {
        mimeType: s.screenshot.mimeType,
        sizeBytes: s.screenshot.sizeBytes,
        width: s.screenshot.width,
        height: s.screenshot.height,
      }
    : null,
  rejectionReason: s.rejectionReason,
  verificationNote: s.verificationNote,
  reviewStartedAt: iso(s.reviewStartedAt),
  reviewStartedBy: person(s.reviewStartedBy, people),
  decidedBy: person(s.decidedBy, people),
  statusHistory: (s.statusHistory ?? []).map((h) => ({
    from: h.from,
    to: h.to,
    actorType: h.actorType,
    actor: h.actorType === ORDER_ACTOR_TYPES.STAFF ? person(h.actor, people) : null,
    note: h.note,
    at: iso(h.at),
  })),
});

// ---------------------------------------------------------------------------------------------
// Customer

const submissionsOf = (orderId, session = null) =>
  PaymentSubmission.find({ order: orderId }).sort({ submittedAt: -1 }).session(session).lean();

/**
 * The payment block of a customer's order: how to pay (live method details while the order
 * still needs paying), the amount due, whether a submission is accepted now, and the history.
 */
export async function customerPaymentView(order) {
  if (!isManual(order)) {
    return {
      kind: kindOf(order),
      method: null,
      amountDue: order.paymentStatus === PAY.PAID ? 0 : order.totals.grandTotal,
      currency: order.totals.currency,
      canSubmit: false,
      submissions: [],
    };
  }
  const [submissions, method] = await Promise.all([
    submissionsOf(order._id),
    findAvailableMethod(order.paymentMethod),
  ]);
  const eligible =
    inStoreCurrency(order) &&
    PAYMENT_SUBMITTABLE_ORDER_STATUSES.includes(order.status) &&
    PAYMENT_SUBMITTABLE_PAYMENT_STATUSES.includes(order.paymentStatus);
  return {
    kind: kindOf(order),
    method: method && eligible ? toCheckoutPaymentMethod(method) : null,
    methodUnavailable: eligible && !method,
    amountDue: order.paymentStatus === PAY.PAID ? 0 : order.totals.grandTotal,
    currency: order.totals.currency,
    canSubmit: eligible && Boolean(method),
    submissions: submissions.map(toCustomerSubmission),
  };
}

/**
 * Who acts on an order's payment: a signed-in customer (their own orders) or a guest holding
 * the order's private key (that one order). `orderFilter` scopes every order query.
 * @typedef {{ userId: string | null, principal: object | null, actorType: string,
 *   orderFilter: object }} PaymentOwner
 */
export const customerOwner = (principal) => ({
  userId: principal.id,
  principal,
  actorType: ORDER_ACTOR_TYPES.CUSTOMER,
  orderFilter: { user: principal.id },
});

/** A guest who opened `order` with its key (orders/guestAccess.js). */
export const guestOwner = (order) => ({
  userId: null,
  principal: null,
  actorType: ORDER_ACTOR_TYPES.GUEST,
  orderFilter: { _id: order._id, user: null },
});

/** Audit fields for the owner: the customer, or an anonymous guest. */
const auditActor = (owner) =>
  owner.principal ? { actor: owner.principal } : { actorType: AUDIT_ACTOR_TYPES.ANONYMOUS };

async function ownOrder(owner, orderNumber) {
  const order = await Order.findOne({ ...owner.orderFilter, orderNumber }).lean();
  if (!order) throw orderNotFound();
  return order;
}

/** Why `order` cannot take a submission now (null: it can). */
function submissionRefusal(order) {
  if (!isManual(order)) {
    return notAllowed(
      kindOf(order) === PAYMENT_METHOD_KINDS.CASH_ON_DELIVERY
        ? 'This order is paid on delivery: nothing to submit.'
        : 'This order does not take manual payment details.',
    );
  }
  if (order.status === ORDER_STATUSES.CANCELLED) return notAllowed('This order was cancelled.');
  if (!inStoreCurrency(order)) {
    return notAllowed(
      `This order is in ${order.totals?.currency}, which this payment method does not accept. Contact us to complete your payment.`,
    );
  }
  if (!PAYMENT_SUBMITTABLE_ORDER_STATUSES.includes(order.status)) {
    return notAllowed('Payment details can no longer be submitted for this order. Contact us.');
  }
  if (order.paymentStatus === PAY.PAID) return notAllowed('This order is already paid.');
  if ([PAY.SUBMITTED, PAY.UNDER_REVIEW].includes(order.paymentStatus)) {
    return ApiError.conflict(
      ERROR_CODES.PAYMENT_ALREADY_SUBMITTED,
      'Your payment details are waiting for verification. You can submit again if they are rejected.',
    );
  }
  if (!PAYMENT_SUBMITTABLE_PAYMENT_STATUSES.includes(order.paymentStatus)) {
    return notAllowed('This order does not accept payment details.');
  }
  return null;
}

function assertRequiredFields(method, body, file) {
  if (method.requireTransactionId && !body.transactionId) {
    throw fieldError('body.transactionId', 'Enter the transaction ID');
  }
  if (method.requireSenderPhone && !body.senderPhone) {
    throw fieldError('body.senderPhone', 'Enter the number you sent the money from');
  }
  if (method.screenshotPolicy === SCREENSHOT_POLICIES.REQUIRED && !file) {
    throw fieldError('file', 'Attach a screenshot of the payment');
  }
  if (method.screenshotPolicy === SCREENSHOT_POLICIES.NONE && file) {
    throw fieldError('file', 'This payment method does not take screenshots');
  }
}

/** E11000 from the two unique partial indexes → the matching 409. Others pass through. */
function mapSubmissionDuplicate(err) {
  if (err?.code !== 11000) return err;
  if (err.keyPattern?.transactionId) {
    return ApiError.conflict(
      ERROR_CODES.DUPLICATE_TRANSACTION_ID,
      'This transaction ID has already been submitted. Check it, or contact us if this is a mistake.',
      [{ path: 'body.transactionId', message: 'Already submitted' }],
    );
  }
  if (err.keyPattern?.order) {
    return ApiError.conflict(
      ERROR_CODES.PAYMENT_ALREADY_SUBMITTED,
      'Your payment details are already waiting for verification.',
    );
  }
  return err;
}

/**
 * POST /orders/:orderNumber/payments. `file`: the optional screenshot (multer). The amount,
 * method snapshot and customer snapshot come from the order and the live method.
 */
export async function submitPayment(owner, orderNumber, body, file, context = null) {
  const order = await ownOrder(owner, orderNumber);
  const refusal = submissionRefusal(order);
  if (refusal) throw refusal;
  const method = await findAvailableMethod(order.paymentMethod);
  if (!method || method.kind !== PAYMENT_METHOD_KINDS.MANUAL) {
    throw ApiError.conflict(
      ERROR_CODES.PAYMENT_METHOD_UNAVAILABLE,
      'This payment method is not available right now. Contact us to complete your payment.',
    );
  }
  assertRequiredFields(method, body, file);

  let stored = null;
  let image = null;
  if (file) {
    image = await processImage(file.buffer);
    try {
      stored = await getPrivateStorage().save(image.buffer, { contentType: image.mimeType });
    } catch (err) {
      throw storageUnavailable(err, 'storage.save_failed');
    }
  }
  try {
    const submission = await inTransaction(async (session) => {
      const updated = await Order.findOneAndUpdate(
        {
          ...owner.orderFilter,
          _id: order._id,
          status: trusted({ $in: PAYMENT_SUBMITTABLE_ORDER_STATUSES }),
          paymentStatus: trusted({ $in: PAYMENT_SUBMITTABLE_PAYMENT_STATUSES }),
        },
        { $set: { paymentStatus: PAY.SUBMITTED } },
        { session, returnDocument: 'after', projection: { _id: 1 } },
      );
      if (!updated) {
        throw (
          submissionRefusal(await Order.findById(order._id).session(session).lean()) ??
          stateConflict()
        );
      }
      const attempt =
        (await PaymentSubmission.countDocuments({ order: order._id }).session(session)) + 1;
      const now = new Date();
      const [created] = await PaymentSubmission.create(
        [
          {
            order: order._id,
            orderNumber: order.orderNumber,
            user: owner.userId,
            customer: { name: order.customer.name, email: order.customer.email ?? null },
            attempt,
            method: {
              methodId: method._id,
              code: method.code,
              kind: method.kind,
              displayName: method.displayName,
              accountNumber: method.accountNumber,
              accountName: method.accountName,
              accountType: method.accountType ?? null,
            },
            amount: order.totals.grandTotal,
            currency: order.totals.currency,
            transactionId: body.transactionId ?? null,
            senderPhone: body.senderPhone ?? null,
            reference: body.reference ?? '',
            screenshot: stored
              ? {
                  key: stored.key,
                  mimeType: image.mimeType,
                  sizeBytes: image.sizeBytes,
                  width: image.width,
                  height: image.height,
                }
              : null,
            status: SUB.SUBMITTED,
            open: true,
            holdsTransactionId: Boolean(body.transactionId),
            statusHistory: [
              {
                from: null,
                to: SUB.SUBMITTED,
                actorType: owner.actorType,
                actor: owner.userId,
                at: now,
              },
            ],
            submittedAt: now,
          },
        ],
        { session },
      );
      await audit.record(
        {
          action: attempt > 1 ? AUDIT_ACTIONS.PAYMENT_RESUBMITTED : AUDIT_ACTIONS.PAYMENT_SUBMITTED,
          ...auditActor(owner),
          ...target(created._id),
          metadata: {
            orderNumber: order.orderNumber,
            method: method.code,
            amount: created.amount,
            currency: created.currency,
            transactionId: created.transactionId,
            hasSenderPhone: Boolean(created.senderPhone),
            hasScreenshot: Boolean(stored),
            attempt,
          },
          context,
        },
        { session },
      );
      return created;
    });
    return toCustomerSubmission(submission.toObject());
  } catch (err) {
    if (stored) await discardScreenshot(stored.key);
    throw mapSubmissionDuplicate(err);
  }
}

/**
 * The private store (S3 `private/payments/`) failed or is not configured: 503, nothing is
 * recorded, and nothing is written anywhere else (no local fallback). Logged without the key.
 */
function storageUnavailable(err, event) {
  logger.error(
    { event, provider: 's3', err: { name: err?.name } },
    'Payment screenshot storage failed',
  );
  return new ApiError(
    503,
    ERROR_CODES.STORAGE_UNAVAILABLE,
    'The screenshot could not be stored or read right now. Please try again.',
  );
}

async function discardScreenshot(key) {
  try {
    await getPrivateStorage().remove(key);
  } catch (err) {
    logger.warn(
      { event: 'storage.cleanup_failed', err: { name: err?.name } },
      'Could not delete an unused payment screenshot',
    );
  }
}

/** POST /orders/:orderNumber/payments/:submissionId/withdraw: only before review starts. */
export async function withdrawSubmission(owner, orderNumber, submissionId, context = null) {
  const order = await ownOrder(owner, orderNumber);
  const result = await inTransaction(async (session) => {
    const now = new Date();
    const sub = await PaymentSubmission.findOneAndUpdate(
      { _id: submissionId, order: order._id, user: owner.userId, status: SUB.SUBMITTED },
      {
        $set: { status: SUB.WITHDRAWN, open: false, holdsTransactionId: false, decidedAt: now },
        $push: {
          statusHistory: {
            from: SUB.SUBMITTED,
            to: SUB.WITHDRAWN,
            actorType: owner.actorType,
            actor: owner.userId,
            at: now,
          },
        },
      },
      { session, returnDocument: 'after' },
    ).lean();
    if (!sub) {
      const exists = await PaymentSubmission.exists({
        _id: submissionId,
        order: order._id,
      }).session(session);
      if (!exists) throw paymentNotFound();
      throw stateConflict('This submission is already being reviewed and cannot be withdrawn.');
    }
    await Order.updateOne(
      { _id: order._id, paymentStatus: PAY.SUBMITTED },
      { $set: { paymentStatus: PAY.UNPAID } },
      { session },
    );
    await audit.record(
      {
        action: AUDIT_ACTIONS.PAYMENT_WITHDRAWN,
        ...auditActor(owner),
        ...target(sub._id),
        metadata: { orderNumber: order.orderNumber, transactionId: sub.transactionId },
        context,
      },
      { session },
    );
    return sub;
  });
  return toCustomerSubmission(result);
}

/**
 * A 60-second presigned S3 URL for the screenshot (ADR-024), only after the caller's access was
 * checked. The object must exist in the bucket's private prefix: a screenshot stored on disk
 * before S3 (or a missing object) is a 404; the application no longer serves local files.
 * @returns {Promise<{ url: string, expiresInSeconds: number }>}
 */
async function screenshotUrl(submission) {
  if (!submission?.screenshot) {
    throw ApiError.notFound(ERROR_CODES.SCREENSHOT_NOT_FOUND, 'No screenshot for this payment');
  }
  const store = getPrivateStorage();
  let url;
  try {
    if (!(await store.exists(submission.screenshot.key))) {
      throw ApiError.notFound(ERROR_CODES.SCREENSHOT_NOT_FOUND, 'The screenshot file is missing');
    }
    url = await store.presignedReadUrl(submission.screenshot.key);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw storageUnavailable(err, 'storage.presign_failed');
  }
  return { url, expiresInSeconds: PRESIGNED_URL_TTL_SECONDS };
}

/** The owner's own screenshot (their order, their submission), or 404. */
export async function customerScreenshot(owner, orderNumber, submissionId) {
  const order = await ownOrder(owner, orderNumber);
  const submission = await PaymentSubmission.findOne(
    { _id: submissionId, order: order._id, user: owner.userId },
    { screenshot: 1 },
  ).lean();
  if (!submission) throw paymentNotFound();
  return screenshotUrl(submission);
}

/**
 * Inside the order-cancel transaction: closes the open submission (if any). The order's own
 * payment status is set by the cancel itself.
 */
export async function closeOpenSubmissionsForCancelledOrder(orderId, actor, session) {
  const open = await PaymentSubmission.find({ order: orderId, open: true }, { status: 1 })
    .session(session)
    .lean();
  const now = new Date();
  for (const s of open) {
    await PaymentSubmission.updateOne(
      { _id: s._id, status: s.status },
      {
        $set: { status: SUB.CANCELLED, open: false, holdsTransactionId: false, decidedAt: now },
        $push: {
          statusHistory: {
            from: s.status,
            to: SUB.CANCELLED,
            actorType: actor.actorType,
            actor: actor.id,
            note: 'Order cancelled',
            at: now,
          },
        },
      },
      { session },
    );
  }
  return open.length;
}

// ---------------------------------------------------------------------------------------------
// Staff

const SORTS = {
  '-submittedAt': { submittedAt: -1, _id: -1 },
  submittedAt: { submittedAt: 1, _id: 1 },
  '-amount': { amount: -1, _id: -1 },
  amount: { amount: 1, _id: 1 },
};

const dayStart = (day) => new Date(`${day}T00:00:00.000Z`);

/** GET /admin/payments. Every filter is a whitelisted field; text filters are escaped. */
export async function listSubmissions(query) {
  const { page, limit, status, method, from, to, transactionId, orderNumber, email, name, sort } =
    query;
  const filter = {};
  if (status) filter.status = status;
  if (method) filter['method.code'] = method;
  if (from || to) {
    const range = {};
    if (from) range.$gte = dayStart(from);
    if (to) range.$lt = new Date(dayStart(to).getTime() + 24 * 3600 * 1000);
    filter.submittedAt = trusted(range);
  }
  if (transactionId) filter.transactionId = transactionId;
  if (orderNumber) filter.orderNumber = trusted({ $regex: `^${escapeRegex(orderNumber)}` });
  if (email) filter['customer.email'] = trusted({ $regex: `^${escapeRegex(email)}` });
  if (name) filter['customer.name'] = trusted({ $regex: escapeRegex(name), $options: 'i' });
  const [rows, total] = await Promise.all([
    PaymentSubmission.find(filter, { statusHistory: 0 })
      .sort(SORTS[sort])
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    PaymentSubmission.countDocuments(filter),
  ]);
  return {
    payments: rows.map(toAdminSubmissionSummary),
    meta: paginationMeta({ page, limit, total }),
  };
}

/**
 * GET /admin/payments/stats: dashboard counters (UTC day for "today"). `verifiedAmount` sums
 * only submissions in the store currency (`currency`): amounts in different currencies are
 * never added together.
 */
export async function paymentStats(now = new Date()) {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const inStore = { $eq: ['$currency', STORE_CURRENCY] };
  const [result] = await PaymentSubmission.aggregate([
    {
      $facet: {
        byStatus: [
          {
            $group: {
              _id: '$status',
              count: { $sum: 1 },
              amount: { $sum: { $cond: [inStore, '$amount', 0] } },
            },
          },
        ],
        today: [{ $match: { submittedAt: { $gte: today } } }, { $count: 'n' }],
      },
    },
  ]);
  const by = Object.fromEntries(result.byStatus.map((r) => [r._id, r]));
  const count = (s) => by[s]?.count ?? 0;
  return {
    total: result.byStatus.reduce((sum, r) => sum + r.count, 0),
    pending: count(SUB.SUBMITTED) + count(SUB.UNDER_REVIEW),
    submitted: count(SUB.SUBMITTED),
    underReview: count(SUB.UNDER_REVIEW),
    verified: count(SUB.VERIFIED),
    rejected: count(SUB.REJECTED),
    submittedToday: result.today[0]?.n ?? 0,
    verifiedAmount: by[SUB.VERIFIED]?.amount ?? 0,
    currency: STORE_CURRENCY,
  };
}

async function loadSubmission(paymentId, session = null) {
  if (!mongoose.isValidObjectId(paymentId)) throw paymentNotFound();
  const s = await PaymentSubmission.findById(paymentId).session(session).lean();
  if (!s) throw paymentNotFound();
  return s;
}

/**
 * GET /admin/payments/:paymentId: the submission, its order, every submission of that order
 * (history) and other submissions that used the same transaction id (fraud check).
 */
export async function getSubmission(paymentId) {
  const s = await loadSubmission(paymentId);
  const [order, history, sameTransaction] = await Promise.all([
    Order.findById(s.order, {
      orderNumber: 1,
      status: 1,
      paymentStatus: 1,
      paymentMethod: 1,
      paymentDetails: 1,
      totals: 1,
      customer: 1,
      placedAt: 1,
    }).lean(),
    submissionsOf(s.order),
    s.transactionId
      ? PaymentSubmission.find(
          { transactionId: s.transactionId, _id: trusted({ $ne: s._id }) },
          { statusHistory: 0 },
        )
          .limit(10)
          .lean()
      : [],
  ]);
  const people = await peopleFor([s, ...history]);
  return {
    payment: toAdminSubmission(s, people),
    order: order && {
      id: order._id.toString(),
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentDetails?.displayName ?? order.paymentMethod,
      totals: order.totals,
      customer: order.customer,
      placedAt: iso(order.placedAt),
    },
    history: history.map((h) => toAdminSubmission(h, people)),
    sameTransactionId: sameTransaction.map(toAdminSubmissionSummary),
  };
}

export async function adminScreenshot(paymentId) {
  return screenshotUrl(await loadSubmission(paymentId));
}

const historyEntry = (from, to, actor, note = '') => ({
  from,
  to,
  actorType: ORDER_ACTOR_TYPES.STAFF,
  actor: actor.id,
  note,
  at: new Date(),
});

/** Moves an open submission on; null when it was not in one of `from` any more. */
// Conditional on the status read in the same transaction: a concurrent change makes it miss.
const transition = (current, from, to, set, actor, note, session) =>
  PaymentSubmission.findOneAndUpdate(
    {
      _id: current._id,
      status: from.includes(current.status) ? current.status : trusted({ $in: [] }),
    },
    { $set: set, $push: { statusHistory: historyEntry(current.status, to, actor, note) } },
    { session, returnDocument: 'after' },
  ).lean();

const decided = (s) =>
  stateConflict(
    s.status === SUB.VERIFIED
      ? 'This payment has already been verified.'
      : `This payment is ${s.status.replace('_', ' ')} and can no longer be changed.`,
  );

/** POST /admin/payments/:paymentId/review (needs payment:verify): submitted → under review. */
export async function startReview(actor, paymentId, context = null) {
  await inTransaction(async (session) => {
    const current = await loadSubmission(paymentId, session);
    const now = new Date();
    const sub = await transition(
      current,
      [SUB.SUBMITTED],
      SUB.UNDER_REVIEW,
      { status: SUB.UNDER_REVIEW, reviewStartedAt: now, reviewStartedBy: actor.id },
      actor,
      '',
      session,
    );
    if (!sub) throw decided(current);
    await Order.updateOne(
      { _id: sub.order, paymentStatus: PAY.SUBMITTED },
      { $set: { paymentStatus: PAY.UNDER_REVIEW } },
      { session },
    );
    await audit.record(
      {
        action: AUDIT_ACTIONS.PAYMENT_REVIEW_STARTED,
        actor,
        ...target(sub._id),
        metadata: { orderNumber: sub.orderNumber, transactionId: sub.transactionId },
        context,
      },
      { session },
    );
  });
  return getSubmission(paymentId);
}

/**
 * POST /admin/payments/:paymentId/approve (payment:verify). The submission becomes verified and
 * the order paid, in one transaction, both conditional: a second (or concurrent) approval, or an
 * order cancelled meanwhile, gets 409 and changes nothing. Stock is never touched (it was
 * deducted at placement) and the order status is left as it is.
 */
export async function approve(actor, paymentId, { note } = {}, context = null) {
  await inTransaction(async (session) => {
    const current = await loadSubmission(paymentId, session);
    const now = new Date();
    const sub = await transition(
      current,
      OPEN_SUBMISSION_STATUSES,
      SUB.VERIFIED,
      {
        status: SUB.VERIFIED,
        open: false,
        decidedAt: now,
        decidedBy: actor.id,
        verificationNote: note ?? '',
      },
      actor,
      note ?? '',
      session,
    );
    if (!sub) throw decided(current);
    const order = await Order.findOneAndUpdate(
      {
        _id: sub.order,
        paymentStatus: trusted({ $in: [PAY.SUBMITTED, PAY.UNDER_REVIEW] }),
        status: trusted({ $ne: ORDER_STATUSES.CANCELLED }),
      },
      {
        $set: {
          paymentStatus: PAY.PAID,
          'payment.paidAt': now,
          'payment.recordedBy': actor.id,
          'payment.note': note ?? '',
          'payment.submission': sub._id,
          'payment.transactionId': sub.transactionId,
        },
      },
      { session, returnDocument: 'after', projection: { orderNumber: 1 } },
    ).lean();
    if (!order) throw stateConflict('The order changed (for example it was cancelled). Reload it.');
    await audit.record(
      {
        action: AUDIT_ACTIONS.PAYMENT_VERIFIED,
        actor,
        ...target(sub._id),
        metadata: {
          orderNumber: sub.orderNumber,
          orderId: sub.order.toString(),
          method: sub.method.code,
          amount: sub.amount,
          currency: sub.currency,
          transactionId: sub.transactionId,
          attempt: sub.attempt,
          before: { paymentStatus: current.status },
          after: { paymentStatus: SUB.VERIFIED, orderPaymentStatus: PAY.PAID },
        },
        context,
      },
      { session },
    );
  });
  return getSubmission(paymentId);
}

/**
 * POST /admin/payments/:paymentId/reject (payment:reject). The reason is shown to the customer,
 * who may then submit corrected details (the transaction id is released).
 */
export async function reject(actor, paymentId, { reason }, context = null) {
  await inTransaction(async (session) => {
    const current = await loadSubmission(paymentId, session);
    const now = new Date();
    const sub = await transition(
      current,
      OPEN_SUBMISSION_STATUSES,
      SUB.REJECTED,
      {
        status: SUB.REJECTED,
        open: false,
        holdsTransactionId: false,
        decidedAt: now,
        decidedBy: actor.id,
        rejectionReason: reason,
      },
      actor,
      reason,
      session,
    );
    if (!sub) throw decided(current);
    await Order.updateOne(
      { _id: sub.order, paymentStatus: trusted({ $in: [PAY.SUBMITTED, PAY.UNDER_REVIEW] }) },
      { $set: { paymentStatus: PAY.REJECTED } },
      { session },
    );
    await audit.record(
      {
        action: AUDIT_ACTIONS.PAYMENT_REJECTED,
        actor,
        ...target(sub._id),
        metadata: {
          orderNumber: sub.orderNumber,
          method: sub.method.code,
          amount: sub.amount,
          transactionId: sub.transactionId,
          attempt: sub.attempt,
          reason,
        },
        context,
      },
      { session },
    );
  });
  return getSubmission(paymentId);
}
