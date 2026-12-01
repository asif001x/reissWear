import { timingSafeEqual } from 'node:crypto';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { env } from '../../config/env.js';
import { ApiError } from '../../lib/ApiError.js';
import { requestContext } from '../../lib/requestContext.js';
import { sendSuccess } from '../../lib/response.js';
import * as courier from './courier.service.js';

const noStore = (res) => res.set('Cache-Control', 'no-store');

export async function status(req, res) {
  noStore(res);
  sendSuccess(res, { steadfast: await courier.integrationStatus() });
}

export async function verify(req, res) {
  noStore(res);
  sendSuccess(res, { steadfast: await courier.verifyConnection(req.user, requestContext(req)) });
}

export async function send(req, res) {
  const order = await courier.sendOrder(req.user, req.params.orderId, requestContext(req));
  noStore(res);
  sendSuccess(res, { order }, { message: 'Sent to Steadfast' });
}

export async function bulk(req, res) {
  const result = await courier.sendBulk(req.user, req.body.orderIds, requestContext(req));
  noStore(res);
  sendSuccess(res, result);
}

export async function refresh(req, res) {
  const order = await courier.refreshOrder(req.user, req.params.orderId, requestContext(req));
  noStore(res);
  sendSuccess(res, { order });
}

export async function reconcile(req, res) {
  const order = await courier.reconcileOrder(req.user, req.params.orderId, requestContext(req));
  noStore(res);
  sendSuccess(res, { order });
}

export async function fraudCheck(req, res) {
  noStore(res);
  sendSuccess(res, { fraudCheck: await courier.fraudCheck(req.params.orderId) });
}

/**
 * Webhook authentication: `Authorization: Bearer <STEADFAST_WEBHOOK_TOKEN>`, compared in
 * constant time. No token configured → 503 (nothing is processed); wrong or missing → 401.
 */
export function verifyWebhookToken(req, res, next) {
  const expected = env.STEADFAST_WEBHOOK_TOKEN;
  if (!expected) {
    return next(
      new ApiError(503, ERROR_CODES.WEBHOOK_NOT_CONFIGURED, 'The webhook is not configured'),
    );
  }
  const header = req.get('authorization') ?? '';
  // The scheme is case-insensitive (RFC 9110); the token is compared exactly.
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  const given = Buffer.from(match ? match[1] : '');
  const wanted = Buffer.from(expected);
  const ok = given.length === wanted.length && timingSafeEqual(given, wanted);
  return ok
    ? next()
    : next(new ApiError(401, ERROR_CODES.WEBHOOK_UNAUTHORIZED, 'Invalid webhook token'));
}

/** POST /api/v1/webhooks/steadfast. Any 2xx tells Steadfast it was received. */
export async function webhook(req, res) {
  const result = await courier.handleWebhook(String(req.body.consignment_id), requestContext(req));
  noStore(res);
  res.status(200).json({ status: 'success', message: `Webhook received (${result})` });
}
