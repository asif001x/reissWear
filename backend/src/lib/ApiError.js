import { ERROR_CODES } from '@shop/shared/constants/errorCodes';

/**
 * Operational error with an HTTP status and a stable machine-readable code.
 * Services throw these; the central errorHandler turns them into responses.
 */
export class ApiError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} message  safe to show to clients
   * @param {unknown} [details]
   */
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static badRequest(code = ERROR_CODES.VALIDATION_ERROR, message = 'Invalid request', details) {
    return new ApiError(400, code, message, details);
  }

  static unauthorized(code = ERROR_CODES.UNAUTHENTICATED, message = 'Authentication required') {
    return new ApiError(401, code, message);
  }

  static forbidden(
    code = ERROR_CODES.FORBIDDEN,
    message = 'You do not have permission to perform this action',
  ) {
    return new ApiError(403, code, message);
  }

  static notFound(code = 'NOT_FOUND', message = 'Resource not found') {
    return new ApiError(404, code, message);
  }

  static conflict(code = ERROR_CODES.DUPLICATE_RESOURCE, message = 'Conflict', details) {
    return new ApiError(409, code, message, details);
  }

  static internal() {
    return new ApiError(500, ERROR_CODES.INTERNAL_ERROR, 'Something went wrong');
  }
}
