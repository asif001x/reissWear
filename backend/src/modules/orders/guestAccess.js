import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ApiError } from '../../lib/ApiError.js';
import { Order } from './order.model.js';

/**
 * Access to a guest order (no account). Placing the order returns a private key (32 random
 * bytes, base64url); only its SHA-256 is stored (`guestKeyHashes`, never returned by the API).
 * The key is sent back in the `X-Order-Key` header. Looking an order up by its number and phone
 * issues another key; at most `GUEST_KEYS_MAX` stay valid (the oldest is dropped).
 * A wrong number, a customer's order or a wrong key all give the same 404.
 */

export const GUEST_KEYS_MAX = 5;

const hashKey = (key) => createHash('sha256').update(key).digest('hex');

export function newGuestKey() {
  const key = randomBytes(32).toString('base64url');
  return { key, hash: hashKey(key) };
}

const sameHash = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const orderNotFound = () =>
  ApiError.notFound(ERROR_CODES.ORDER_NOT_FOUND, 'Order not found');

/** Adds a key to a guest order and returns it (the oldest beyond the limit stops working). */
export async function issueGuestKey(orderId, { session = null } = {}) {
  const { key, hash } = newGuestKey();
  await Order.updateOne(
    { _id: orderId, user: null },
    { $push: { guestKeyHashes: { $each: [hash], $slice: -GUEST_KEYS_MAX } } },
    { session },
  );
  return key;
}

/** The guest order `orderNumber` if `key` opens it; 404 otherwise. */
export async function findGuestOrder(orderNumber, key, { session = null } = {}) {
  if (typeof key !== 'string' || !key) throw orderNotFound();
  const order = await Order.findOne({ orderNumber, user: null })
    .select('+guestKeyHashes')
    .session(session)
    .lean();
  const hash = hashKey(key);
  if (!order || !(order.guestKeyHashes ?? []).some((h) => sameHash(h, hash))) {
    throw orderNotFound();
  }
  delete order.guestKeyHashes;
  return order;
}

const digits = (value) => String(value ?? '').replace(/\D/g, '');

/**
 * Whether two phone numbers are the same: digits only, and when both have at least 10 digits
 * the last 10 are compared (so +880 1712-345678 and 01712345678 match).
 */
export function samePhone(a, b) {
  const x = digits(a);
  const y = digits(b);
  if (x.length < 6 || y.length < 6) return false;
  if (x.length >= 10 && y.length >= 10) return x.slice(-10) === y.slice(-10);
  return x === y;
}
