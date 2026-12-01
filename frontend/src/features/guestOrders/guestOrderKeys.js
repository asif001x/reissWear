/**
 * Private keys of the guest orders placed (or looked up) in this browser: `{ [orderNumber]:
 * key }` in localStorage, so the guest can come back to their order. The key is also in the
 * private link (`/orders/track/<number>#key=<key>`); the fragment is never sent to a server.
 * Storage can be unavailable (private mode, blocked): every access is guarded.
 */
const STORAGE_KEY = 'shop.guestOrders';
const MAX_ORDERS = 20;
const KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function read(storage) {
  try {
    const value = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

export const isGuestOrderKey = (key) => typeof key === 'string' && KEY_PATTERN.test(key);

export function guestOrderKey(orderNumber, storage = globalThis.localStorage) {
  const key = read(storage)[orderNumber];
  return isGuestOrderKey(key) ? key : null;
}

export function saveGuestOrderKey(orderNumber, key, storage = globalThis.localStorage) {
  if (!isGuestOrderKey(key)) return;
  try {
    const entries = Object.entries(read(storage)).filter(([n]) => n !== orderNumber);
    entries.push([orderNumber, key]);
    storage?.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries.slice(-MAX_ORDERS))));
  } catch {
    // Not saved: the private link still works.
  }
}

/** The private link to a guest order (absolute, to copy or bookmark). */
export const guestOrderLink = (orderNumber, key, origin = globalThis.location?.origin ?? '') =>
  `${origin}/orders/track/${encodeURIComponent(orderNumber)}#key=${key}`;

/** The key in a URL fragment such as `#key=...`, or null. */
export function keyFromHash(hash) {
  const key = new URLSearchParams(String(hash ?? '').replace(/^#/, '')).get('key');
  return isGuestOrderKey(key) ? key : null;
}
