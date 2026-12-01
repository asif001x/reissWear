import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ApiError } from '../lib/ApiError.js';

export function notFound(req, res, next) {
  next(ApiError.notFound(ERROR_CODES.ROUTE_NOT_FOUND, 'Route not found'));
}
