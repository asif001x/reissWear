import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ACCOUNT_TYPES } from '@shop/shared/constants/roles';
import { ApiError } from '../lib/ApiError.js';

/**
 * Runs after `authenticate`. Customer-only areas (`/account/*`: profile, address book) refuse
 * staff sessions with 403 FORBIDDEN, so customer and staff accounts stay separate even though
 * they share the cookies (D2).
 */
export function requireCustomer(req, res, next) {
  if (!req.user) throw ApiError.unauthorized();
  if (req.user.accountType !== ACCOUNT_TYPES.CUSTOMER) {
    throw ApiError.forbidden(ERROR_CODES.FORBIDDEN, 'This area is for customer accounts');
  }
  next();
}
