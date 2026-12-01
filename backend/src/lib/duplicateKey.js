import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ApiError } from './ApiError.js';

/**
 * Turns a MongoDB duplicate-key error (E11000) on a known unique field into a 409 with a
 * field-level message the admin UI can show next to the input. `messages` maps the indexed
 * field (e.g. `slug`, `variants.sku`) to `[bodyPath, message]`. Other errors are returned
 * unchanged (the error handler maps unknown duplicates to a generic 409).
 * @param {unknown} err
 * @param {Record<string, [string, string]>} messages
 */
export function mapDuplicateKey(err, messages) {
  if (err?.code !== 11000) return err;
  const field = Object.keys(err.keyPattern ?? {}).find((key) => messages[key]);
  if (!field) return err;
  const [path, message] = messages[field];
  return ApiError.conflict(ERROR_CODES.DUPLICATE_RESOURCE, message, [{ path, message }]);
}
