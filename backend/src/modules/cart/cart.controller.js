import { sendSuccess } from '../../lib/response.js';
import * as carts from './cart.service.js';

// Every call passes req.user.id: the service only ever touches the signed-in customer's cart.

export async function getCart(req, res) {
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, { cart: await carts.getCart(req.user.id) });
}

export async function addItem(req, res) {
  sendSuccess(
    res,
    { cart: await carts.addItem(req.user.id, req.body) },
    {
      message: 'Added to your cart',
    },
  );
}

export async function updateItem(req, res) {
  sendSuccess(res, { cart: await carts.updateItem(req.user.id, req.params.itemId, req.body) });
}

export async function removeItem(req, res) {
  sendSuccess(
    res,
    { cart: await carts.removeItem(req.user.id, req.params.itemId) },
    {
      message: 'Removed from your cart',
    },
  );
}

export async function clearCart(req, res) {
  sendSuccess(res, { cart: await carts.clearCart(req.user.id) }, { message: 'Cart cleared' });
}

export async function revalidateCart(req, res) {
  sendSuccess(res, { cart: await carts.revalidateCart(req.user.id) });
}

export async function mergeCart(req, res) {
  sendSuccess(res, { cart: await carts.mergeCart(req.user.id, req.body) });
}

/** Public: prices a guest bag. Nothing is stored. */
export async function priceGuestCart(req, res) {
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, { cart: await carts.priceGuestCart(req.body) });
}
