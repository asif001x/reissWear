import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { logger } from '../config/logger.js';
import { ApiError } from '../lib/ApiError.js';
import { buildErrorBody } from '../lib/response.js';

// body-parser / raw-body error types → safe client-facing errors.
const BODY_PARSER_ERRORS = {
  'entity.parse.failed': [400, ERROR_CODES.INVALID_JSON, 'Request body is not valid JSON'],
  'entity.too.large': [413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'Request body is too large'],
  'encoding.unsupported': [415, ERROR_CODES.UNSUPPORTED_MEDIA_TYPE, 'Unsupported content encoding'],
  'charset.unsupported': [415, ERROR_CODES.UNSUPPORTED_MEDIA_TYPE, 'Unsupported charset'],
  'request.aborted': [400, ERROR_CODES.VALIDATION_ERROR, 'Request was aborted'],
};

/** Maps any thrown value to an ApiError. Unknown errors become a generic 500. */
export function toApiError(err) {
  if (err instanceof ApiError) return err;

  if (err instanceof ZodError) {
    const details = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    return ApiError.badRequest(ERROR_CODES.VALIDATION_ERROR, 'Invalid request', details);
  }

  const bodyError = err && typeof err.type === 'string' && BODY_PARSER_ERRORS[err.type];
  if (bodyError) return new ApiError(...bodyError);

  if (err instanceof mongoose.Error.CastError) {
    const isId = err.kind === 'ObjectId';
    return ApiError.badRequest(
      isId ? ERROR_CODES.INVALID_ID : ERROR_CODES.VALIDATION_ERROR,
      isId ? 'Invalid identifier' : 'Invalid request',
      [{ path: err.path, message: 'Invalid value' }],
    );
  }

  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((e) => ({ path: e.path, message: e.message }));
    return ApiError.badRequest(ERROR_CODES.VALIDATION_ERROR, 'Invalid request', details);
  }

  // optimisticConcurrency: the document changed between read and write (e.g. two tabs).
  if (err instanceof mongoose.Error.VersionError) {
    return ApiError.conflict(
      ERROR_CODES.CONCURRENT_UPDATE,
      'This was changed somewhere else at the same time. Please reload and try again.',
    );
  }

  if (err?.code === 11000) {
    return ApiError.conflict(ERROR_CODES.DUPLICATE_RESOURCE, 'Resource already exists', {
      fields: Object.keys(err.keyPattern ?? {}),
    });
  }

  return ApiError.internal();
}

// Express recognises error middleware by its four parameters.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  const apiError = toApiError(err);
  const log = req.log ?? logger;

  // Expected (operational) ApiErrors are already visible in the request log line with their
  // status. Only unexpected errors are logged here, with full detail, keyed by requestId.
  if (!(err instanceof ApiError) && apiError.status >= 500) {
    log.error({ err, requestId: req.id }, 'Unhandled error');
  }

  if (res.headersSent) {
    // Too late to send a JSON error; let Node close the connection.
    req.socket?.destroy();
    return;
  }

  res.status(apiError.status).json(buildErrorBody(apiError, req.id));
}
