import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { idempotencyKey } from '@shop/shared/schemas/catalogue';
import { ApiError } from '../../lib/ApiError.js';
import { requestContext } from '../../lib/requestContext.js';
import { sendSuccess } from '../../lib/response.js';
import * as checkout from '../checkout/checkout.service.js';
import * as orders from './orders.service.js';

// Customer handlers pass req.user.id (or req.user): services only reach the customer's orders.

const noStore = (res) => res.set('Cache-Control', 'no-store');

export async function quote(req, res) {
  noStore(res);
  sendSuccess(res, { quote: await checkout.quote(req.user.id, req.body) });
}

function requireIdempotencyKey(req) {
  const key = idempotencyKey.safeParse(req.get('Idempotency-Key'));
  if (!key.success) {
    const message = 'Send an Idempotency-Key header (a UUID) with every order';
    throw ApiError.badRequest(ERROR_CODES.VALIDATION_ERROR, message, [
      { path: 'headers.idempotency-key', message },
    ]);
  }
  return key.data;
}

/** Requires an `Idempotency-Key` header (UUID). A retry returns the first order (200). */
export async function placeOrder(req, res) {
  const { order, replayed } = await checkout.placeOrder(
    req.user,
    req.body,
    requireIdempotencyKey(req),
    requestContext(req),
    req.orderClient,
  );
  noStore(res);
  sendSuccess(
    res,
    { order, replayed },
    { status: replayed ? 200 : 201, message: replayed ? 'Order already placed' : 'Order placed' },
  );
}

// ---- Guest orders (no account) ----------------------------------------------------------------

export async function quoteGuest(req, res) {
  noStore(res);
  sendSuccess(res, { quote: await checkout.quoteGuest(req.body) });
}

/** Like placeOrder; the response also carries the order's private key (`guestKey`), once. */
export async function placeGuestOrder(req, res) {
  const key = requireIdempotencyKey(req);
  const { order, replayed, guestKey } = await checkout.placeGuestOrder(
    req.body,
    key,
    requestContext(req),
    req.orderClient,
  );
  noStore(res);
  sendSuccess(
    res,
    { order, replayed, guestKey },
    { status: replayed ? 200 : 201, message: replayed ? 'Order already placed' : 'Order placed' },
  );
}

export async function lookupGuestOrder(req, res) {
  noStore(res);
  const result = await orders.lookupGuestOrder(req.body);
  // An account order: its status only (no key, no details). A guest order: as before.
  if (result.access === 'status') {
    sendSuccess(res, { access: 'status', tracking: result.tracking });
    return;
  }
  sendSuccess(res, { access: 'full', order: result.order, guestKey: result.key });
}

/** `req.guestOrder`: set by `guestOrderAccess` once the key was checked. */
export async function getGuestOrder(req, res) {
  noStore(res);
  sendSuccess(res, { order: await orders.getGuestOrder(req.guestOrder) });
}

export async function cancelGuestOrder(req, res) {
  noStore(res);
  const order = await orders.cancelByGuest(req.guestOrder, req.body, requestContext(req));
  sendSuccess(res, { order }, { message: 'Order cancelled' });
}

export async function listMyOrders(req, res) {
  noStore(res);
  const { orders: list, meta } = await orders.listCustomerOrders(req.user.id, req.query);
  sendSuccess(res, list, { meta });
}

export async function getMyOrder(req, res) {
  noStore(res);
  sendSuccess(res, { order: await orders.getCustomerOrder(req.user.id, req.params.orderNumber) });
}

export async function cancelMyOrder(req, res) {
  const order = await orders.cancelByCustomer(
    req.user,
    req.params.orderNumber,
    req.body,
    requestContext(req),
  );
  sendSuccess(res, { order }, { message: 'Order cancelled' });
}

// --- Staff (/admin/orders) ---

export async function listOrders(req, res) {
  const { orders: list, meta } = await orders.listOrders(req.query);
  sendSuccess(res, list, { meta });
}

export async function getOrder(req, res) {
  sendSuccess(res, { order: await orders.getOrder(req.params.orderId) });
}

export async function changeStatus(req, res) {
  const order = await orders.changeStatus(
    req.user,
    req.params.orderId,
    req.body,
    requestContext(req),
  );
  sendSuccess(res, { order }, { message: 'Order status updated' });
}

export async function cancelOrder(req, res) {
  const order = await orders.cancelByStaff(
    req.user,
    req.params.orderId,
    req.body,
    requestContext(req),
  );
  sendSuccess(res, { order }, { message: 'Order cancelled' });
}

export async function recordPayment(req, res) {
  const order = await orders.recordPayment(
    req.user,
    req.params.orderId,
    req.body,
    requestContext(req),
  );
  sendSuccess(res, { order }, { message: 'Payment recorded' });
}

export async function addNote(req, res) {
  const order = await orders.addNote(req.user, req.params.orderId, req.body, requestContext(req));
  sendSuccess(res, { order }, { status: 201, message: 'Note added' });
}
