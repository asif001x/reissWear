import { guestOrderKey } from '@shop/shared/schemas/commerce';
import { guestOwner } from '../payments/payments.service.js';
import { findGuestOrder, orderNotFound } from './guestAccess.js';

/**
 * Guest order routes: the `X-Order-Key` header must open the order in `:orderNumber` (a guest
 * order). Sets `req.guestOrder` and `req.orderOwner` (for the shared payment handlers).
 * A missing, malformed or wrong key is the same 404 as an unknown order.
 */
export async function guestOrderAccess(req, res, next) {
  const key = guestOrderKey.safeParse(req.get('X-Order-Key'));
  if (!key.success) throw orderNotFound();
  const order = await findGuestOrder(req.params.orderNumber, key.data);
  req.guestOrder = order;
  req.orderOwner = guestOwner(order);
  next();
}
