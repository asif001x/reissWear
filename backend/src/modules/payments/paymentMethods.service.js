import mongoose from 'mongoose';
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES } from '@shop/shared/constants/audit';
import {
  OPEN_SUBMISSION_STATUSES,
  PAYMENT_GATEWAY_PROVIDERS,
  PAYMENT_LIMITS,
  PAYMENT_METHOD_KINDS,
  PAYMENT_METHOD_STATUSES,
  PAYMENT_METHODS,
  SCREENSHOT_POLICIES,
} from '@shop/shared/constants/commerce';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { isGatewayIntegrated } from '../../integrations/payments/index.js';
import { ApiError } from '../../lib/ApiError.js';
import { mapDuplicateKey } from '../../lib/duplicateKey.js';
import { inTransaction } from '../../lib/transaction.js';
import * as audit from '../audit/audit.service.js';
import { MEDIA_ENTITY_TYPES } from '../media/media.model.js';
import {
  detachMedia,
  removeUnusedMedia,
  replaceImage,
  toPublicImageRef,
} from '../media/media.service.js';
import { Order } from '../orders/order.model.js';
import { PaymentMethod } from './paymentMethod.model.js';
import { PaymentSubmission } from './paymentSubmission.model.js';

/**
 * Payment method configuration (Phase 8). Admins configure where customers send money; the
 * shop never calls a payment provider. Rules enforced here (not only in the form):
 * - `cod` is the one cash-on-delivery method: it can be renamed, described and switched off,
 *   but not deleted, and it has no receiving account or submission settings.
 * - A manual method may be enabled before its receiving account is entered, but it is only
 *   offered at checkout once it has one (a customer is never sent to pay a missing number).
 * - A gateway method (SSLCommerz) can only be enabled when its provider is integrated in the
 *   API (none is): it is never offered, never takes submissions and is never deleted.
 * - Staff must always be able to identify a payment: a transaction id or a required screenshot.
 * - A method used by any order is never deleted (history keeps its snapshot); deactivate it.
 */

const { ACTIVE, INACTIVE } = PAYMENT_METHOD_STATUSES;
const COD = PAYMENT_METHODS.COD;
const isCod = (m) => m.kind === PAYMENT_METHOD_KINDS.CASH_ON_DELIVERY;
const isGateway = (m) => m.kind === PAYMENT_METHOD_KINDS.GATEWAY;

/**
 * Whether customers can choose `m` at checkout, and why not:
 * `gateway_not_integrated` · `inactive` · `missing_account` (manual, no receiving number).
 */
export function checkoutAvailability(m) {
  if (isGateway(m) && !isGatewayIntegrated(m.provider)) {
    return { offered: false, reason: 'gateway_not_integrated' };
  }
  if (m.status !== ACTIVE) return { offered: false, reason: 'inactive' };
  if (m.kind === PAYMENT_METHOD_KINDS.MANUAL && !m.accountNumber) {
    return { offered: false, reason: 'missing_account' };
  }
  return { offered: true, reason: null };
}
const target = (id) => ({ targetType: AUDIT_TARGET_TYPES.PAYMENT_METHOD, targetId: id });
const entity = (id) => ({ entityType: MEDIA_ENTITY_TYPES.PAYMENT_METHOD, entityId: id });

const notFound = () =>
  ApiError.notFound(ERROR_CODES.PAYMENT_METHOD_NOT_FOUND, 'Payment method not found');
const DUPLICATE = { code: ['body.code', 'Another payment method already uses this code'] };
const codeTaken = () =>
  ApiError.conflict(ERROR_CODES.PAYMENT_METHOD_CODE_TAKEN, 'This code is reserved', [
    { path: 'body.code', message: '"cod" is reserved for cash on delivery' },
  ]);
const incomplete = (path, message) =>
  new ApiError(422, ERROR_CODES.PAYMENT_METHOD_INCOMPLETE, message, [{ path, message }]);

/** Built-in COD used when no `cod` document exists yet (databases seeded before Phase 8). */
const BUILT_IN_COD = Object.freeze({
  _id: null,
  code: COD,
  kind: PAYMENT_METHOD_KINDS.CASH_ON_DELIVERY,
  displayName: 'Cash on delivery',
  description: 'Pay the courier when your order arrives.',
  instructions: 'Pay the courier in cash when your order arrives. Nothing is charged online.',
  accountNumber: '',
  accountName: '',
  accountType: null,
  logo: null,
  requireTransactionId: false,
  requireSenderPhone: false,
  screenshotPolicy: SCREENSHOT_POLICIES.NONE,
  status: ACTIVE,
  sortOrder: 0,
});

/**
 * Seeded by `npm run seed` (idempotent: missing methods are inserted, existing ones are never
 * changed; `npm run payments:migrate` reconciles databases seeded earlier). Defaults:
 * - cash on delivery: enabled;
 * - bKash, Nagad: enabled, manual Send Money, WITHOUT an account number (nothing is
 *   hard-coded): they appear at checkout once an admin enters the shop's receiving number;
 * - SSLCommerz: a gateway, disabled; it cannot be enabled until the integration exists.
 */
export const DEFAULT_PAYMENT_METHODS = Object.freeze([
  { ...BUILT_IN_COD, _id: undefined, sortOrder: 0 },
  {
    code: 'bkash',
    kind: PAYMENT_METHOD_KINDS.MANUAL,
    displayName: 'bKash',
    description: 'Send Money with bKash, then submit the transaction ID.',
    instructions:
      'Open your bKash app and choose "Send Money". Send the exact order amount to the number ' +
      'shown, then enter the Transaction ID (TrxID) and the number you sent from.',
    screenshotPolicy: SCREENSHOT_POLICIES.OPTIONAL,
    status: ACTIVE,
    sortOrder: 1,
  },
  {
    code: 'nagad',
    kind: PAYMENT_METHOD_KINDS.MANUAL,
    displayName: 'Nagad',
    description: 'Send Money with Nagad, then submit the transaction ID.',
    instructions:
      'Open your Nagad app and choose "Send Money". Send the exact order amount to the number ' +
      'shown, then enter the Transaction ID and the number you sent from.',
    screenshotPolicy: SCREENSHOT_POLICIES.OPTIONAL,
    status: ACTIVE,
    sortOrder: 2,
  },
  {
    code: 'sslcommerz',
    kind: PAYMENT_METHOD_KINDS.GATEWAY,
    provider: PAYMENT_GATEWAY_PROVIDERS.SSLCOMMERZ,
    displayName: 'SSLCommerz',
    description: 'Cards, mobile banking and internet banking through SSLCommerz.',
    instructions: '',
    requireTransactionId: false,
    requireSenderPhone: false,
    screenshotPolicy: SCREENSHOT_POLICIES.NONE,
    status: INACTIVE,
    sortOrder: 3,
  },
]);

export async function seedPaymentMethods() {
  const created = [];
  for (const { _id, ...method } of DEFAULT_PAYMENT_METHODS) {
    const result = await PaymentMethod.updateOne(
      { code: method.code },
      { $setOnInsert: method },
      { upsert: true },
    );
    if (result.upsertedCount) created.push(method.code);
  }
  return created;
}

/**
 * `npm run payments:migrate` (docs/README "Payment method defaults"): brings a database seeded
 * before these defaults in line with them, without touching receiving accounts, instructions,
 * names, logos, order or history:
 * - `sslcommerz` becomes a gateway (`kind: gateway`, `provider: sslcommerz`) and is disabled;
 *   it was a "manual" method before. Existing submissions keep their snapshot and can still be
 *   decided by staff; orders keep their `paymentDetails`.
 * - `bkash` and `nagad` are enabled if they are disabled.
 * - missing default methods are inserted (as the seed does).
 * Dry run unless `apply`. Each change is a conditional update on the state that was read, in a
 * transaction with a system audit entry (`reason: payment_method_defaults`).
 * @returns {Promise<{ changes: Array<{ code: string, before: object, after: object }>,
 *   inserted: string[], missing: string[], notes: string[] }>}
 */
export async function migratePaymentMethodDefaults({ apply = false } = {}) {
  const existing = await PaymentMethod.find({}).lean();
  const byCode = Object.fromEntries(existing.map((m) => [m.code, m]));
  const changes = [];
  const notes = [];

  const ssl = byCode.sslcommerz;
  if (ssl) {
    const after = {
      kind: PAYMENT_METHOD_KINDS.GATEWAY,
      provider: PAYMENT_GATEWAY_PROVIDERS.SSLCOMMERZ,
      status: isGatewayIntegrated(PAYMENT_GATEWAY_PROVIDERS.SSLCOMMERZ) ? ssl.status : INACTIVE,
    };
    const before = { kind: ssl.kind, provider: ssl.provider ?? null, status: ssl.status };
    if (Object.keys(after).some((k) => before[k] !== after[k])) {
      changes.push({ method: ssl, before, after });
    }
    const open = await PaymentSubmission.countDocuments({
      'method.code': 'sslcommerz',
      status: mongoose.trusted({ $in: OPEN_SUBMISSION_STATUSES }),
    });
    if (open) {
      notes.push(
        `${open} open SSLCommerz (manual) submission(s) remain: staff can still approve or reject them in /admin/payments.`,
      );
    }
  }
  for (const code of ['bkash', 'nagad']) {
    const m = byCode[code];
    if (m && m.kind === PAYMENT_METHOD_KINDS.MANUAL && m.status !== ACTIVE) {
      changes.push({ method: m, before: { status: m.status }, after: { status: ACTIVE } });
    }
    if (m && !m.accountNumber) {
      notes.push(
        `${m.displayName}: no receiving account number yet. It is not offered at checkout until an admin enters one in /admin/payment-methods.`,
      );
    }
  }
  const missing = DEFAULT_PAYMENT_METHODS.map((m) => m.code).filter((c) => !byCode[c]);

  if (!apply) {
    return {
      changes: changes.map(({ method, before, after }) => ({ code: method.code, before, after })),
      inserted: [],
      missing,
      notes,
    };
  }

  const applied = [];
  for (const { method, before, after } of changes) {
    const done = await inTransaction(async (session) => {
      // Conditional on what was read: a concurrent admin edit makes this a no-op (reported).
      const filter = { _id: method._id, status: before.status };
      if ('kind' in before) filter.kind = before.kind;
      const result = await PaymentMethod.updateOne(filter, { $set: after }, { session });
      if (!result.modifiedCount) return false;
      const metadata = { code: method.code, before, after, reason: 'payment_method_defaults' };
      if (before.status !== after.status) {
        await audit.record(
          {
            action: AUDIT_ACTIONS.PAYMENT_METHOD_STATUS_CHANGED,
            ...target(method._id),
            metadata: { ...metadata, before: before.status, after: after.status },
          },
          { session },
        );
      }
      if ('kind' in before) {
        await audit.record(
          {
            action: AUDIT_ACTIONS.PAYMENT_METHOD_UPDATED,
            ...target(method._id),
            metadata: {
              ...metadata,
              before: { kind: before.kind, provider: before.provider },
              after: { kind: after.kind, provider: after.provider },
            },
          },
          { session },
        );
      }
      return true;
    });
    if (done) applied.push({ code: method.code, before, after });
    else notes.push(`${method.code}: changed by someone else meanwhile; not modified.`);
  }
  const inserted = missing.length ? await seedPaymentMethods() : [];
  return { changes: applied, inserted, missing: [], notes };
}

// ---------------------------------------------------------------------------------------------
// Views

/** What a customer sees at checkout and on an order awaiting payment. */
export const toCheckoutPaymentMethod = (m) => ({
  code: m.code,
  kind: m.kind,
  displayName: m.displayName,
  description: m.description ?? '',
  instructions: m.instructions ?? '',
  accountNumber: isCod(m) ? null : m.accountNumber,
  accountName: isCod(m) ? null : m.accountName || null,
  accountType: isCod(m) ? null : (m.accountType ?? null),
  logo: toPublicImageRef(m.logo),
  requireTransactionId: !isCod(m) && m.requireTransactionId,
  requireSenderPhone: !isCod(m) && m.requireSenderPhone,
  screenshotPolicy: isCod(m) ? SCREENSHOT_POLICIES.NONE : m.screenshotPolicy,
});

export const toAdminPaymentMethod = (m, usage = { orders: 0, submissions: 0 }) => ({
  id: m._id?.toString() ?? null,
  ...toCheckoutPaymentMethod(m),
  accountNumber: m.accountNumber ?? '',
  accountName: m.accountName ?? '',
  status: m.status,
  sortOrder: m.sortOrder,
  builtIn: isCod(m),
  provider: m.provider ?? null,
  // Gateways: whether the provider is implemented in the API (false for every provider today).
  integrated: isGateway(m) ? isGatewayIntegrated(m.provider) : null,
  checkout: checkoutAvailability(m),
  usage,
  createdAt: m.createdAt ?? null,
  updatedAt: m.updatedAt ?? null,
});

// ---------------------------------------------------------------------------------------------
// Checkout

/**
 * Methods customers can choose, in display order: enabled, with a receiving account (manual),
 * and never a gateway whose provider is not integrated, even if its document says `active`
 * (e.g. edited directly in the database). COD is built in until a `cod` document exists.
 */
export async function availableMethods({ session = null } = {}) {
  const all = await PaymentMethod.find({}).sort({ sortOrder: 1, _id: 1 }).session(session).lean();
  const usable = all.filter((m) => checkoutAvailability(m).offered);
  if (!all.some((m) => m.code === COD)) usable.unshift(BUILT_IN_COD);
  return usable;
}

/** The active method with this code, or null. */
export async function findAvailableMethod(code, { session = null } = {}) {
  return (await availableMethods({ session })).find((m) => m.code === code) ?? null;
}

// ---------------------------------------------------------------------------------------------
// Admin

async function usageOf(codes) {
  const [orders, submissions] = await Promise.all([
    Order.aggregate([
      { $match: { paymentMethod: mongoose.trusted({ $in: codes }) } },
      { $group: { _id: '$paymentMethod', count: { $sum: 1 } } },
    ]),
    PaymentSubmission.aggregate([
      { $match: { 'method.code': mongoose.trusted({ $in: codes }) } },
      { $group: { _id: '$method.code', count: { $sum: 1 } } },
    ]),
  ]);
  const by = (rows) => Object.fromEntries(rows.map((r) => [r._id, r.count]));
  const o = by(orders);
  const s = by(submissions);
  return Object.fromEntries(codes.map((c) => [c, { orders: o[c] ?? 0, submissions: s[c] ?? 0 }]));
}

export async function listMethods() {
  const methods = await PaymentMethod.find({}).sort({ sortOrder: 1, _id: 1 }).lean();
  const usage = await usageOf(methods.map((m) => m.code));
  return methods.map((m) => toAdminPaymentMethod(m, usage[m.code]));
}

async function loadMethod(methodId, session = null) {
  if (!mongoose.isValidObjectId(methodId)) throw notFound();
  const method = await PaymentMethod.findById(methodId).session(session);
  if (!method) throw notFound();
  return method;
}

export async function getMethod(methodId) {
  const method = await loadMethod(methodId);
  const usage = await usageOf([method.code]);
  return toAdminPaymentMethod(method.toObject(), usage[method.code]);
}

const gatewayNotIntegrated = (m) =>
  ApiError.conflict(
    ERROR_CODES.PAYMENT_GATEWAY_NOT_INTEGRATED,
    `${m.displayName} is a payment gateway that is not integrated yet. It stays disabled until a real integration is implemented and configured.`,
    [{ path: 'body.status', message: 'The gateway integration is not implemented' }],
  );

/** The rules a saved method must satisfy (create and every update). */
function assertConsistent(m) {
  if (isCod(m)) return;
  if (isGateway(m)) {
    if (m.status === ACTIVE && !isGatewayIntegrated(m.provider)) throw gatewayNotIntegrated(m);
    return;
  }
  if (!m.requireTransactionId && m.screenshotPolicy !== SCREENSHOT_POLICIES.REQUIRED) {
    throw incomplete(
      'body.screenshotPolicy',
      'Without a required transaction ID, a screenshot must be required',
    );
  }
}

const AUDITED = [
  'displayName',
  'description',
  'instructions',
  'accountNumber',
  'accountName',
  'accountType',
  'requireTransactionId',
  'requireSenderPhone',
  'screenshotPolicy',
  'status',
];
const snapshot = (m) => ({
  ...Object.fromEntries(AUDITED.map((k) => [k, m[k] ?? null])),
  logoId: m.logo?.media?.toString() ?? null,
});

export async function createMethod(actor, body, context = null) {
  if (body.code === COD) throw codeTaken();
  try {
    const created = await inTransaction(async (session) => {
      if ((await PaymentMethod.countDocuments({}).session(session)) >= PAYMENT_LIMITS.MAX_METHODS) {
        throw ApiError.conflict(
          ERROR_CODES.CATALOGUE_LIMIT_REACHED,
          `At most ${PAYMENT_LIMITS.MAX_METHODS} payment methods`,
        );
      }
      const last = await PaymentMethod.findOne({}, { sortOrder: 1 })
        .sort({ sortOrder: -1 })
        .session(session)
        .lean();
      const { logoId, ...fields } = body;
      const method = new PaymentMethod({
        ...fields,
        kind: PAYMENT_METHOD_KINDS.MANUAL,
        status: fields.status ?? INACTIVE,
        sortOrder: (last?.sortOrder ?? -1) + 1,
        createdBy: actor.id,
        updatedBy: actor.id,
      });
      const logo = await replaceImage(null, logoId, entity(method._id), {
        session,
        path: 'body.logoId',
      });
      method.logo = logo.ref;
      assertConsistent(method);
      await method.save({ session });
      await audit.record(
        {
          action: AUDIT_ACTIONS.PAYMENT_METHOD_CREATED,
          actor,
          ...target(method._id),
          metadata: { code: method.code, after: snapshot(method) },
          context,
        },
        { session },
      );
      return method;
    });
    return getMethod(created._id);
  } catch (err) {
    throw mapDuplicateKey(err, DUPLICATE);
  }
}

const COD_EDITABLE = new Set(['displayName', 'description', 'instructions', 'status', 'logoId']);
// Gateways have no receiving account or submission settings (the integration would bring its
// own checkout flow).
const GATEWAY_EDITABLE = new Set(['displayName', 'description', 'status', 'logoId']);

export async function updateMethod(actor, methodId, changes, context = null) {
  const { released } = await inTransaction(async (session) => {
    const method = await loadMethod(methodId, session);
    if (isCod(method) || isGateway(method)) {
      const editable = isCod(method) ? COD_EDITABLE : GATEWAY_EDITABLE;
      const refused = Object.keys(changes).filter((k) => !editable.has(k));
      if (refused.length) {
        const message = isCod(method)
          ? 'Cash on delivery has no receiving account or submission settings'
          : 'A payment gateway has no receiving account, instructions or submission settings';
        throw ApiError.badRequest(
          ERROR_CODES.VALIDATION_ERROR,
          message,
          refused.map((k) => ({ path: `body.${k}`, message })),
        );
      }
    }
    const before = snapshot(method);
    const { logoId, ...fields } = changes;
    for (const [k, v] of Object.entries(fields)) method[k] = v;
    const logo = await replaceImage(method.logo, logoId, entity(method._id), {
      session,
      path: 'body.logoId',
    });
    if (logo.changed) method.logo = logo.ref;
    assertConsistent(method);

    const after = snapshot(method);
    const changed = Object.keys(after).filter(
      (k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]),
    );
    if (!changed.length) return { released: null };
    method.updatedBy = actor.id;
    await method.save({ session });

    if (changed.includes('status')) {
      await audit.record(
        {
          action: AUDIT_ACTIONS.PAYMENT_METHOD_STATUS_CHANGED,
          actor,
          ...target(method._id),
          metadata: { code: method.code, before: before.status, after: after.status },
          context,
        },
        { session },
      );
    }
    const other = changed.filter((k) => k !== 'status');
    if (other.length) {
      await audit.record(
        {
          action: AUDIT_ACTIONS.PAYMENT_METHOD_UPDATED,
          actor,
          ...target(method._id),
          metadata: {
            code: method.code,
            before: Object.fromEntries(other.map((k) => [k, before[k]])),
            after: Object.fromEntries(other.map((k) => [k, after[k]])),
          },
          context,
        },
        { session },
      );
    }
    return { released: logo.released };
  });
  await removeUnusedMedia([released]);
  return getMethod(methodId);
}

/** Only never-used manual methods can be deleted; anything with history is deactivated. */
export async function deleteMethod(actor, methodId, context = null) {
  const released = await inTransaction(async (session) => {
    const method = await loadMethod(methodId, session);
    if (isCod(method)) {
      throw ApiError.conflict(
        ERROR_CODES.PAYMENT_METHOD_IN_USE,
        'Cash on delivery cannot be deleted. Deactivate it instead.',
      );
    }
    if (isGateway(method)) {
      throw ApiError.conflict(
        ERROR_CODES.PAYMENT_METHOD_IN_USE,
        'Payment gateways are part of the configuration and cannot be deleted. Keep it disabled.',
      );
    }
    const [orders, submissions] = await Promise.all([
      Order.countDocuments({ paymentMethod: method.code }).session(session),
      PaymentSubmission.countDocuments({ 'method.code': method.code }).session(session),
    ]);
    if (orders || submissions) {
      throw ApiError.conflict(
        ERROR_CODES.PAYMENT_METHOD_IN_USE,
        'This method has been used by orders. Deactivate it instead of deleting it.',
      );
    }
    if (method.logo) await detachMedia(method.logo.media, entity(method._id), { session });
    await PaymentMethod.deleteOne({ _id: method._id }).session(session);
    await audit.record(
      {
        action: AUDIT_ACTIONS.PAYMENT_METHOD_DELETED,
        actor,
        ...target(method._id),
        metadata: { code: method.code, before: snapshot(method) },
        context,
      },
      { session },
    );
    return method.logo?.media ?? null;
  });
  await removeUnusedMedia([released]);
}

/** `methodIds`: every method, in the new order. */
export async function reorderMethods(actor, { methodIds }, context = null) {
  await inTransaction(async (session) => {
    const all = await PaymentMethod.find({}, { code: 1, sortOrder: 1 }).session(session).lean();
    const known = new Set(all.map((m) => m._id.toString()));
    if (methodIds.length !== all.length || methodIds.some((id) => !known.has(id))) {
      const message = 'List every payment method exactly once';
      throw ApiError.badRequest(ERROR_CODES.VALIDATION_ERROR, message, [
        { path: 'body.methodIds', message },
      ]);
    }
    await PaymentMethod.bulkWrite(
      methodIds.map((id, index) => ({
        updateOne: {
          filter: { _id: id },
          update: { $set: { sortOrder: index, updatedBy: actor.id } },
        },
      })),
      { session },
    );
    const codeOf = Object.fromEntries(all.map((m) => [m._id.toString(), m.code]));
    await audit.record(
      {
        action: AUDIT_ACTIONS.PAYMENT_METHODS_REORDERED,
        actor,
        // Concerns every method: no single target; the new order is in the metadata.
        metadata: { order: methodIds.map((id) => codeOf[id]) },
        context,
      },
      { session },
    );
  });
  return listMethods();
}
