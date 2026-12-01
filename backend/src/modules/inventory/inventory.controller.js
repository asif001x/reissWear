import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { idempotencyKey } from '@shop/shared/schemas/catalogue';
import { ApiError } from '../../lib/ApiError.js';
import { requestContext } from '../../lib/requestContext.js';
import { sendSuccess } from '../../lib/response.js';
import * as inventory from './inventory.service.js';

export async function listInventory(req, res) {
  const { items, meta } = await inventory.listInventory(req.query);
  sendSuccess(res, items, { meta });
}

/** Requires an `Idempotency-Key` header (UUID); repeating it returns the first result (200). */
export async function adjustStock(req, res) {
  const key = idempotencyKey.safeParse(req.get('Idempotency-Key'));
  if (!key.success) {
    const message = 'Send an Idempotency-Key header (a UUID) with every stock adjustment';
    throw ApiError.badRequest(ERROR_CODES.VALIDATION_ERROR, message, [
      { path: 'headers.idempotency-key', message },
    ]);
  }
  const result = await inventory.adjustStock(req.user, req.body, key.data, requestContext(req));
  sendSuccess(res, result, {
    status: result.replayed ? 200 : 201,
    message: result.replayed ? 'Already applied' : 'Stock adjusted',
  });
}

export async function listMovements(req, res) {
  const { movements, meta } = await inventory.listMovements(req.query);
  sendSuccess(res, movements, { meta });
}
