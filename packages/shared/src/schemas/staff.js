import { z } from 'zod';
import { personName } from './auth.js';
import { email, objectId, paginationQuery } from './common.js';

/**
 * Staff account states the admin API exposes. `invited`: an invitation was sent and not yet
 * accepted (the account cannot sign in). `deleted` accounts are never listed.
 */
export const STAFF_STATUSES = Object.freeze({
  INVITED: 'invited',
  ACTIVE: 'active',
  SUSPENDED: 'suspended',
});

/** Statuses an admin can set directly (suspend / reactivate). */
export const STAFF_SETTABLE_STATUSES = Object.freeze([
  STAFF_STATUSES.ACTIVE,
  STAFF_STATUSES.SUSPENDED,
]);

export const staffIdParams = z.strictObject({ staffId: objectId });

export const staffListQuery = paginationQuery.extend({
  status: z.enum(Object.values(STAFF_STATUSES)).optional(),
  roleId: objectId.optional(),
  q: z.string().trim().min(1).max(100).optional(),
});

export const staffInviteBody = z.strictObject({
  name: personName,
  email,
  roleId: objectId,
});

export const staffUpdateBody = z
  .strictObject({
    roleId: objectId.optional(),
    status: z.enum(STAFF_SETTABLE_STATUSES).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to update' });
