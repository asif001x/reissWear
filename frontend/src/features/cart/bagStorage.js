import { MAX_LINES, MAX_LINE_QUANTITY } from './cartSlice.js';

/**
 * Keeps the guest bag across reloads. Only `{ slug, sku, quantity }` is stored: no prices, no
 * personal data, no tokens (tokens live in httpOnly cookies only, ADR-013). Anything malformed
 * is dropped, and storage errors (private mode, quota, blocked) are ignored: the bag then
 * simply lasts until the page is closed.
 */
const KEY = 'shop.bag.v1';
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SKU = /^[A-Z0-9][A-Z0-9._-]{0,63}$/;

const valid = (line) =>
  line &&
  typeof line.slug === 'string' &&
  SLUG.test(line.slug) &&
  typeof line.sku === 'string' &&
  SKU.test(line.sku) &&
  Number.isInteger(line.quantity) &&
  line.quantity >= 1 &&
  line.quantity <= MAX_LINE_QUANTITY;

export function loadBag(storage = globalThis.localStorage) {
  try {
    const parsed = JSON.parse(storage?.getItem(KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(valid)
      .slice(0, MAX_LINES)
      .map(({ slug, sku, quantity }) => ({ slug, sku, quantity }));
  } catch {
    return [];
  }
}

export function saveBag(lines, storage = globalThis.localStorage) {
  try {
    if (lines.length) storage?.setItem(KEY, JSON.stringify(lines));
    else storage?.removeItem(KEY);
  } catch {
    // Storage unavailable: keep the bag in memory only.
  }
}

/** Saves the bag whenever it changes. Returns the unsubscribe function. */
export function persistBag(store, storage = globalThis.localStorage) {
  let previous = store.getState().cart.lines;
  return store.subscribe(() => {
    const { lines } = store.getState().cart;
    if (lines === previous) return;
    previous = lines;
    saveBag(lines, storage);
  });
}
