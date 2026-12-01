import { AUDIT_ACTIONS } from '@shop/shared/constants/audit';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ACCOUNT_TYPES } from '@shop/shared/constants/roles';
import { ApiError } from '../lib/ApiError.js';
import { requestContext } from '../lib/requestContext.js';
import { recordAccessDenied } from '../modules/audit/audit.service.js';

/**
 * Runs after `authenticate` (which already rejects missing, invalid or revoked sessions and
 * suspended or deleted users with 401). Admits only staff whose role currently exists:
 * - no principal → 401 (defence in depth if mounted without `authenticate`)
 * - customer → 403 FORBIDDEN
 * - staff without a valid role (unassigned or deleted role) → 403 FORBIDDEN
 *
 * Signed-in accounts refused here are recorded as `access.admin_denied` (throttled per account
 * and method; the path is truncated). Anonymous requests are not recorded: anyone can send
 * them, so they belong in the request log, not the audit log.
 */
export async function requireStaff(req, res, next) {
  if (!req.user) throw ApiError.unauthorized();
  const isStaff = req.user.accountType === ACCOUNT_TYPES.STAFF;
  if (!isStaff || !req.user.role) {
    const path = `${req.baseUrl ?? ''}${req.path ?? ''}`.slice(0, 120);
    await recordAccessDenied(`admin:${req.user.id}:${req.method}`, {
      action: AUDIT_ACTIONS.ACCESS_ADMIN_DENIED,
      outcome: 'denied',
      actor: req.user,
      metadata: { method: req.method, path, reason: isStaff ? 'no_role' : 'not_staff' },
      context: requestContext(req),
    });
    throw ApiError.forbidden(ERROR_CODES.FORBIDDEN, 'Staff access required');
  }
  next();
}
