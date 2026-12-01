import mongoose from 'mongoose';
import { z } from 'zod';
import {
  ALL_AUDIT_ACTIONS,
  AUDIT_ACTOR_TYPES,
  AUDIT_OUTCOMES,
  AUDIT_TARGET_TYPES,
} from '@shop/shared/constants/audit';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ACCOUNT_TYPES } from '@shop/shared/constants/roles';
import { encodeAuditCursor } from '@shop/shared/schemas/audit';
import { logger } from '../../config/logger.js';
import { ApiError } from '../../lib/ApiError.js';
import { AuditLog } from './auditLog.model.js';

/**
 * Central audit recording (Phase 2, Milestone 2C). This module depends only on its model, the
 * logger and @shop/shared, so every other module (auth, staff, roles, middleware) can import it
 * without a dependency cycle.
 *
 * Failure policy (docs/ARCHITECTURE.md §8):
 * - `record(entry, { session })` throws on failure. Admin changes call it inside their
 *   transaction, so a change is never committed without its audit entry (and vice versa).
 * - `recordSafely(entry)` is for events where the outcome is already decided (a failed sign-in,
 *   a refused request, a sign-out): an audit failure must not change that outcome, so it is
 *   logged at error level as `audit.write_failed` instead of being thrown. Never silent.
 */

const REDACTED = '[REDACTED]';
// Keys whose values are never stored, at any depth.
const SENSITIVE_KEY =
  /pass(word|wd)?|secret|token|cookie|authori[sz]ation|jwt|hash|otp|api[-_]?key|credential|signature/i;
const JWT = /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/;
// Our single-use link tokens and refresh tokens: 32 random bytes, base64url (mixed case).
const RAW_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const looksLikeSecret = (text) =>
  JWT.test(text) || (RAW_TOKEN.test(text) && /[A-Z]/.test(text) && /[a-z]/.test(text));

const LIMITS = Object.freeze({ DEPTH: 4, KEYS: 30, ITEMS: 50, STRING: 300 });

/**
 * A copy of `value` that is safe to store: sensitive keys and token-shaped strings are
 * replaced with "[REDACTED]", ids and dates become strings, strings and lists are capped, and
 * anything else (functions, class instances, `$`-prefixed or dotted keys) is dropped.
 */
export function sanitizeMetadata(value, depth = 0) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    if (looksLikeSecret(value)) return REDACTED;
    return value.length > LIMITS.STRING ? `${value.slice(0, LIMITS.STRING)}…` : value;
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (value instanceof mongoose.Types.ObjectId) return value.toString();
  if (depth >= LIMITS.DEPTH) return '[TRUNCATED]';
  if (Array.isArray(value)) {
    return value.slice(0, LIMITS.ITEMS).map((item) => sanitizeMetadata(item, depth + 1));
  }
  if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
    return undefined;
  }
  const out = {};
  for (const [key, item] of Object.entries(value).slice(0, LIMITS.KEYS)) {
    if (key.startsWith('$') || key.includes('.') || key.length > 60) continue;
    if (SENSITIVE_KEY.test(key)) {
      out[key] = REDACTED;
      continue;
    }
    const clean = sanitizeMetadata(item, depth + 1);
    if (clean !== undefined) out[key] = clean;
  }
  return out;
}

const objectIdLike = z
  .union([z.string(), z.instanceof(mongoose.Types.ObjectId)])
  .refine((v) => mongoose.isValidObjectId(v), 'Invalid id');

// Callers are our own services: an invalid entry is a programming error (thrown, 500).
const entrySchema = z.strictObject({
  action: z.enum(ALL_AUDIT_ACTIONS),
  // The principal from `authenticate`, or { id, accountType, email, role } built by a service.
  actor: z
    .object({
      id: objectIdLike,
      accountType: z.enum(Object.values(ACCOUNT_TYPES)),
      email: z.string().max(254).nullish(),
      role: z.string().max(60).nullish(),
    })
    .nullish(),
  // Only needed without an actor: `system` (default) or `anonymous`.
  actorType: z.enum([AUDIT_ACTOR_TYPES.SYSTEM, AUDIT_ACTOR_TYPES.ANONYMOUS]).optional(),
  outcome: z.enum(Object.values(AUDIT_OUTCOMES)).default(AUDIT_OUTCOMES.SUCCESS),
  targetType: z.enum(Object.values(AUDIT_TARGET_TYPES)).nullish(),
  targetId: objectIdLike.nullish(),
  metadata: z.record(z.string(), z.unknown()).default({}),
  // From `requestContext(req)`; absent for system events.
  context: z
    .object({
      ip: z.string().nullish(),
      userAgent: z.string().nullish(),
      requestId: z.string().nullish(),
    })
    .nullish(),
});

function toDocument(entry) {
  const parsed = entrySchema.safeParse(entry);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid audit entry (${issues.join('; ')})`);
  }
  const { action, actor, actorType, outcome, targetType, targetId, metadata, context } =
    parsed.data;
  if (Boolean(targetType) !== Boolean(targetId)) {
    throw new Error('Invalid audit entry (targetType and targetId go together)');
  }
  if (actor && actorType) {
    throw new Error('Invalid audit entry (actorType is derived from the actor)');
  }
  return {
    action,
    outcome,
    actor: actor?.id ?? null,
    actorType: actor ? actor.accountType : (actorType ?? AUDIT_ACTOR_TYPES.SYSTEM),
    actorEmail: actor?.email ?? null,
    actorRole: actor?.accountType === ACCOUNT_TYPES.STAFF ? (actor.role ?? null) : null,
    targetType: targetType ?? null,
    targetId: targetId ?? null,
    metadata: sanitizeMetadata(metadata),
    ipAddress: context?.ip?.slice(0, 64) ?? null,
    userAgent: context?.userAgent?.slice(0, 300) ?? null,
    requestId: context?.requestId?.slice(0, 64) ?? null,
  };
}

/**
 * Writes one audit entry. Pass `{ session }` to make it part of the caller's transaction.
 * Throws on invalid input or a failed write.
 * @param {{ action: string, actor?: { id: string, accountType: string, email?: string,
 *   role?: string | null } | null, actorType?: 'system' | 'anonymous', outcome?: string,
 *   targetType?: string, targetId?: unknown, metadata?: Record<string, unknown>,
 *   context?: { ip?: string, userAgent?: string, requestId?: string } }} entry
 * @param {{ session?: import('mongoose').ClientSession | null }} [options]
 */
export async function record(entry, { session = null } = {}) {
  const [created] = await AuditLog.create([toDocument(entry)], { session });
  return created;
}

/**
 * Best effort, for events whose outcome is already decided. A failure is logged (never the
 * metadata, which can name accounts) and does not throw.
 */
export async function recordSafely(entry) {
  try {
    return await record(entry);
  } catch (err) {
    logger.error(
      { event: 'audit.write_failed', action: entry?.action, err: { name: err?.name } },
      'Could not write an audit log entry',
    );
    return null;
  }
}

// Errors that mean "a guard refused this", worth an audit entry when staff hit them.
const DENIAL_CODES = new Set([
  ERROR_CODES.FORBIDDEN,
  ERROR_CODES.ESCALATION_FORBIDDEN,
  ERROR_CODES.PERMISSION_RESERVED,
  ERROR_CODES.SELF_ACTION_FORBIDDEN,
  ERROR_CODES.SYSTEM_ROLE_PROTECTED,
  ERROR_CODES.LAST_SUPER_ADMIN,
]);

/**
 * Called from a service's `catch`: if `err` is a guard refusal, records `entry` as a denied
 * attempt (with the error code and the missing permissions, if any). The caller rethrows.
 * Runs outside the failed transaction, which was rolled back.
 */
export async function recordDenial(err, entry) {
  if (!(err instanceof ApiError) || !DENIAL_CODES.has(err.code)) return;
  const missing = Array.isArray(err.details)
    ? err.details.map((d) => d?.message).filter((m) => typeof m === 'string')
    : [];
  await recordSafely({
    ...entry,
    outcome: AUDIT_OUTCOMES.DENIED,
    metadata: {
      ...entry.metadata,
      code: err.code,
      ...(missing.length ? { missingPermissions: missing } : {}),
    },
  });
}

/**
 * Refused admin requests are recorded at most once per actor, request and window, so a client
 * retrying in a loop cannot flood the audit log. In-process (like the rate limiters).
 */
const THROTTLE_MS = 60 * 1000;
const THROTTLE_MAX_KEYS = 10_000;
const recentDenials = new Map();

export async function recordAccessDenied(key, entry) {
  const now = Date.now();
  const last = recentDenials.get(key);
  if (last && now - last < THROTTLE_MS) return null;
  if (recentDenials.size >= THROTTLE_MAX_KEYS) recentDenials.clear();
  recentDenials.set(key, now);
  return recordSafely(entry);
}

/** Tests only: forget the access-denied throttle. */
export const resetAccessDeniedThrottle = () => recentDenials.clear();

// ----------------------------------------------------------------------------------------------
// Reading (GET /admin/audit-logs). There is deliberately no update or delete.

/** The only audit-log shape returned by the admin API. */
export const toPublicAuditLog = (log) => ({
  id: log._id.toString(),
  action: log.action,
  outcome: log.outcome,
  actor: log.actor
    ? {
        id: log.actor.toString(),
        type: log.actorType,
        email: log.actorEmail,
        role: log.actorRole,
      }
    : { id: null, type: log.actorType, email: null, role: null },
  target: log.targetType ? { type: log.targetType, id: log.targetId.toString() } : null,
  metadata: log.metadata ?? {},
  ipAddress: log.ipAddress,
  userAgent: log.userAgent,
  requestId: log.requestId,
  createdAt: log.createdAt,
});

/**
 * Newest first, `limit` per page, cursor pagination. Every filter is an exact match on an
 * indexed field (plus the date range), so a query never scans the whole collection unbounded.
 */
export async function listAuditLogs({
  limit,
  cursor,
  actor,
  actorEmail,
  actorType,
  action,
  outcome,
  targetType,
  targetId,
  from,
  to,
}) {
  const and = [];
  const filter = {};
  if (actor) filter.actor = actor;
  if (actorEmail) filter.actorEmail = actorEmail;
  if (actorType) filter.actorType = actorType;
  if (action) filter.action = action;
  if (outcome) filter.outcome = outcome;
  if (targetType) filter.targetType = targetType;
  if (targetId) filter.targetId = targetId;
  // `sanitizeFilter` is on: operators are built here from validated values, never from input.
  if (from || to) {
    and.push({
      createdAt: mongoose.trusted({ ...(from && { $gte: from }), ...(to && { $lte: to }) }),
    });
  }
  if (cursor) {
    // (`trusted` marks field values: that is where `sanitizeFilter` looks.)
    and.push({
      $or: [
        { createdAt: mongoose.trusted({ $lt: cursor.createdAt }) },
        {
          createdAt: cursor.createdAt,
          _id: mongoose.trusted({ $lt: new mongoose.Types.ObjectId(cursor.id) }),
        },
      ],
    });
  }
  if (and.length) filter.$and = and;

  const logs = await AuditLog.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .lean();
  const hasNextPage = logs.length > limit;
  const page = hasNextPage ? logs.slice(0, limit) : logs;
  const last = page.at(-1);
  return {
    auditLogs: page.map(toPublicAuditLog),
    meta: {
      limit,
      hasNextPage,
      nextCursor: hasNextPage
        ? encodeAuditCursor({ createdAt: last.createdAt, id: last._id })
        : null,
    },
  };
}

export async function getAuditLog(auditLogId) {
  const log = await AuditLog.findById(auditLogId).lean();
  if (!log) throw ApiError.notFound(ERROR_CODES.AUDIT_LOG_NOT_FOUND, 'Audit log entry not found');
  return toPublicAuditLog(log);
}
