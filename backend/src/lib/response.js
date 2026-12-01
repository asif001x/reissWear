/**
 * Standard success envelope (docs/API_DOCUMENTATION.md §1):
 * { success: true, data, message?, meta? }
 * @param {import('express').Response} res
 * @param {unknown} [data]
 * @param {{ status?: number, message?: string, meta?: object }} [options]
 */
export function sendSuccess(res, data = null, { status = 200, message, meta } = {}) {
  const body = { success: true, data };
  if (message) body.message = message;
  if (meta) body.meta = meta;
  return res.status(status).json(body);
}

/** Error envelope. Used only by the central errorHandler. */
export function buildErrorBody({ code, message, details }, requestId) {
  const error = { code, message };
  if (details !== undefined) error.details = details;
  return { success: false, error, requestId };
}
