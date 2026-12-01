import { z } from 'zod';
import {
  ALL_AUDIT_ACTIONS,
  AUDIT_ACTOR_TYPES,
  AUDIT_OUTCOMES,
  AUDIT_TARGET_TYPES,
} from '../constants/audit.js';
import { PAGINATION } from '../constants/pagination.js';
import { email, objectId } from './common.js';

export const auditLogIdParams = z.strictObject({ auditLogId: objectId });

// Opaque to clients: base64url of `<createdAt ms>:<id>` of the last entry on the previous page.
export const auditCursor = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/, 'Invalid cursor')
  .transform((value, ctx) => {
    const decoded = decodeBase64Url(value);
    const match = decoded && /^(\d{1,15}):([a-f\d]{24})$/.exec(decoded);
    if (!match) {
      ctx.addIssue({ code: 'custom', message: 'Invalid cursor' });
      return z.NEVER;
    }
    return { createdAt: new Date(Number(match[1])), id: match[2] };
  });

/** Encodes the cursor that points after `entry` (`{ createdAt, id }`). */
export const encodeAuditCursor = ({ createdAt, id }) =>
  encodeBase64Url(`${new Date(createdAt).getTime()}:${id}`);

function encodeBase64Url(text) {
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64Url(value) {
  try {
    return atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  } catch {
    return null;
  }
}

const isoDate = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

/**
 * GET /admin/audit-logs. Newest first, cursor pagination (no page numbers: audit logs grow
 * without bound and deep `skip` is slow). Every filter is exact and backed by an index.
 */
export const auditLogListQuery = z
  .strictObject({
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION.MAX_LIMIT)
      .default(PAGINATION.DEFAULT_LIMIT),
    cursor: auditCursor.optional(),
    actor: objectId.optional(),
    actorEmail: email.optional(),
    actorType: z.enum(Object.values(AUDIT_ACTOR_TYPES)).optional(),
    action: z.enum(ALL_AUDIT_ACTIONS).optional(),
    outcome: z.enum(Object.values(AUDIT_OUTCOMES)).optional(),
    targetType: z.enum(Object.values(AUDIT_TARGET_TYPES)).optional(),
    targetId: objectId.optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
  })
  .refine((q) => !q.targetId || q.targetType, {
    message: 'targetId needs targetType',
    path: ['targetId'],
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: '`from` must be before `to`',
    path: ['from'],
  });
