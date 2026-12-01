import { AUDIT_ACTIONS } from '@shop/shared/constants/audit';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { isKnownPermission } from '@shop/shared/constants/permissions';
import { ACCOUNT_TYPES, hasPermission } from '@shop/shared/constants/roles';
import { ApiError } from '../lib/ApiError.js';
import { requestContext } from '../lib/requestContext.js';
import { recordAccessDenied } from '../modules/audit/audit.service.js';

/**
 * authorize(...permissions): the request proceeds only if the staff principal holds **every**
 * listed permission. The check uses the shared `hasPermission` and `req.user`, which
 * `authenticate` built from the database on this request (D1). Nothing the client sends (body,
 * query, headers, token claims) is consulted.
 *
 * A staff member refused here is recorded as `access.permission_denied` (throttled per staff
 * member and route). The entry names the route pattern, never ids or query values.
 *
 * Misuse fails at startup, not at request time: no permissions, or one missing from the
 * catalogue, throws. The returned middleware carries `requiredPermissions` so tests can prove
 * every admin route declares one.
 * @param {...string} permissions
 */
export function authorize(...permissions) {
  if (permissions.length === 0) throw new Error('authorize() needs at least one permission');
  const unknown = permissions.filter((p) => !isKnownPermission(p));
  if (unknown.length) throw new Error(`authorize(): unknown permission(s) ${unknown.join(', ')}`);

  const required = Object.freeze([...permissions]);
  const middleware = async (req, res, next) => {
    const user = req.user;
    if (!user) throw ApiError.unauthorized();
    const isStaff = user.accountType === ACCOUNT_TYPES.STAFF;
    if (!isStaff || !required.every((p) => hasPermission(user, p))) {
      if (isStaff) {
        const route = `${req.baseUrl ?? ''}${req.route?.path ?? ''}`;
        await recordAccessDenied(`perm:${user.id}:${req.method}:${route}`, {
          action: AUDIT_ACTIONS.ACCESS_PERMISSION_DENIED,
          outcome: 'denied',
          actor: user,
          metadata: {
            method: req.method,
            route,
            requiredPermissions: required,
            missingPermissions: required.filter((p) => !hasPermission(user, p)),
          },
          context: requestContext(req),
        });
      }
      throw ApiError.forbidden(
        ERROR_CODES.FORBIDDEN,
        'You do not have permission to perform this action',
      );
    }
    next();
  };
  middleware.requiredPermissions = required;
  return middleware;
}
