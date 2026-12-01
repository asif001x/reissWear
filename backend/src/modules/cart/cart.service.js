import mongoose from 'mongoose';
import { CART_LIMITS } from '@shop/shared/constants/commerce';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ApiError } from '../../lib/ApiError.js';
import { Cart, cartExpiry } from './cart.model.js';
import {
  lineImage,
  loadSellableProducts,
  priceLines,
  toPricedLineResponse,
} from './cart.pricing.js';
import { isPublicVariant } from '../storefront/storefront.visibility.js';

/**
 * The signed-in customer's server cart (Phase 5). Every function takes the customer's id from
 * the session (`req.user.id`) and only ever reads or writes that customer's cart, so there is
 * no way to name another customer's cart. Products are named by slug and SKU (the public
 * identifiers); prices and stock are always read live and never accepted from the client.
 * Adding to the cart reserves nothing: stock is only taken when an order is placed.
 */

const MAX_ATTEMPTS = 4;

const unavailable = () =>
  ApiError.notFound(ERROR_CODES.PRODUCT_UNAVAILABLE, 'This product is not available');
const itemNotFound = () =>
  ApiError.notFound(ERROR_CODES.CART_ITEM_NOT_FOUND, 'This item is not in your cart');

const tooMany = (available) =>
  ApiError.conflict(
    ERROR_CODES.INSUFFICIENT_STOCK,
    available > 0 ? `Only ${available} left in stock` : 'This item is out of stock',
    [{ path: 'body.quantity', message: `Available: ${available}` }],
  );

const plainValues = (map) => (map instanceof Map ? Object.fromEntries(map) : { ...(map ?? {}) });

/** The response for a cart (or an empty one). */
export async function toCartResponse(cart) {
  const lines = cart?.items ?? [];
  const priced = await priceLines(
    lines.map((l) => ({
      _id: l._id,
      product: l.product,
      variantId: l.variantId,
      slug: l.slug,
      sku: l.sku,
      name: l.name,
      image: l.image,
      optionValues: l.optionValues,
      quantity: l.quantity,
      seenPrice: l.seenPrice,
    })),
  );
  return {
    items: priced.lines.map(toPricedLineResponse),
    itemCount: priced.itemCount,
    lineCount: lines.length,
    subtotal: priced.subtotal,
    currency: priced.currency,
    hasBlockingIssues: priced.hasBlockingIssues,
    hasPriceChanges: priced.hasPriceChanges,
    // Checkout needs a non-empty cart with nothing to fix and no unreviewed price change.
    checkoutReady: lines.length > 0 && !priced.hasBlockingIssues && !priced.hasPriceChanges,
    updatedAt: cart?.updatedAt ?? null,
  };
}

const findCart = (userId) => Cart.findOne({ user: userId });

/**
 * Runs a read-modify-write on the customer's cart, creating it if needed. A concurrent change
 * (another tab, a double click) makes `save` fail on the version check; the change is then
 * re-applied to the fresh cart, so no update is lost and no duplicate line can appear.
 */
async function updateCart(userId, change) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const cart = (await findCart(userId)) ?? new Cart({ user: userId, items: [] });
      const result = await change(cart);
      cart.expiresAt = cartExpiry();
      await cart.save();
      return { cart, result };
    } catch (err) {
      const retry =
        err instanceof mongoose.Error.VersionError || (err?.code === 11000 && err.keyPattern?.user);
      if (!retry || attempt >= MAX_ATTEMPTS) throw err;
    }
  }
}

export async function getCart(userId) {
  return toCartResponse(await findCart(userId).lean());
}

/** A sellable product (by slug) and its public variant (by SKU), or a 404. */
async function findSellable(slug, sku) {
  const { bySlug } = await loadSellableProducts({ slugs: [slug] });
  const product = bySlug.get(slug);
  if (!product) throw unavailable();
  const variant = product.variants.find((v) => v.sku === sku);
  if (!variant || !isPublicVariant(variant)) {
    throw ApiError.notFound(ERROR_CODES.VARIANT_NOT_FOUND, 'This option is not available');
  }
  return { product, variant };
}

const snapshot = (product, variant) => ({
  slug: product.slug,
  sku: variant.sku,
  name: product.name,
  image: lineImage(product, variant),
  optionValues: plainValues(variant.optionValues),
  seenPrice: variant.price,
});

/**
 * POST /cart/items. Adding a variant that is already in the cart raises that line's quantity.
 * The total must fit the per-line limit and the stock available now.
 */
export async function addItem(userId, { slug, sku, quantity }) {
  const { product, variant } = await findSellable(slug, sku);
  const { cart } = await updateCart(userId, (cart) => {
    const line = cart.items.find((l) => l.variantId.equals(variant._id));
    const total = (line?.quantity ?? 0) + quantity;
    if (total > CART_LIMITS.MAX_LINE_QUANTITY) {
      throw ApiError.conflict(
        ERROR_CODES.CART_LIMIT_REACHED,
        `You can add at most ${CART_LIMITS.MAX_LINE_QUANTITY} of one item`,
        [{ path: 'body.quantity', message: `Already in your cart: ${line?.quantity ?? 0}` }],
      );
    }
    if (total > variant.stock) throw tooMany(Math.max(0, variant.stock - (line?.quantity ?? 0)));
    if (line) {
      // The customer has just seen the product page: its price is the one they accepted.
      line.set({ ...snapshot(product, variant), quantity: total });
      return;
    }
    if (cart.items.length >= CART_LIMITS.MAX_LINES) {
      throw ApiError.conflict(
        ERROR_CODES.CART_LIMIT_REACHED,
        `Your cart can hold at most ${CART_LIMITS.MAX_LINES} different items`,
      );
    }
    cart.items.push({
      product: product._id,
      variantId: variant._id,
      ...snapshot(product, variant),
      quantity,
    });
  });
  return toCartResponse(cart);
}

/**
 * PATCH /cart/items/:itemId. Only for an item that can still be bought; an unavailable item
 * can only be removed. Raising the quantity is checked against the stock available now.
 */
export async function updateItem(userId, itemId, { quantity }) {
  const { cart } = await updateCart(userId, async (cart) => {
    const line = cart.items.id(itemId);
    if (!line) throw itemNotFound();
    const { byId } = await loadSellableProducts({ ids: [line.product] });
    const product = byId.get(line.product.toString());
    const variant = product?.variants.find((v) => v._id.equals(line.variantId));
    if (!variant || !isPublicVariant(variant)) {
      throw ApiError.conflict(
        ERROR_CODES.PRODUCT_UNAVAILABLE,
        'This item is no longer available. Remove it from your cart.',
      );
    }
    if (quantity > variant.stock) throw tooMany(variant.stock);
    line.quantity = quantity;
  });
  return toCartResponse(cart);
}

export async function removeItem(userId, itemId) {
  const { cart } = await updateCart(userId, (cart) => {
    const line = cart.items.id(itemId);
    if (!line) throw itemNotFound();
    line.deleteOne();
  });
  return toCartResponse(cart);
}

export async function clearCart(userId) {
  const { cart } = await updateCart(userId, (cart) => {
    cart.items = [];
  });
  return toCartResponse(cart);
}

/**
 * POST /cart/revalidate: the customer has reviewed the cart. Prices they were warned about
 * become the prices they have seen, quantities above the stock are lowered to what is left,
 * and display snapshots are refreshed. Unavailable and sold-out items stay (marked) until the
 * customer removes them, so nothing disappears without them noticing.
 */
export async function revalidateCart(userId) {
  const { cart, result } = await updateCart(userId, async (cart) => {
    const priced = await priceLines(cart.items.map((l) => ({ ...l.toObject(), _id: l._id })));
    const adjusted = [];
    for (const [index, p] of priced.lines.entries()) {
      if (!p.variant) continue;
      const line = cart.items[index];
      const quantity = p.variant.stock > 0 ? Math.min(line.quantity, p.maxQuantity) : line.quantity;
      if (quantity !== line.quantity)
        adjusted.push({ sku: p.variant.sku, from: line.quantity, to: quantity });
      line.set({ ...snapshot(p.product, p.variant), quantity });
    }
    return { adjusted };
  });
  return { ...(await toCartResponse(cart)), adjusted: result.adjusted };
}

/**
 * POST /cart/merge: the guest bag, added after sign-in. Merging is forgiving: items that can
 * no longer be bought are skipped, and quantities are capped at the line limit and the stock.
 * The response says what was skipped or reduced.
 */
export async function mergeCart(userId, { items }) {
  const { bySlug } = await loadSellableProducts({ slugs: [...new Set(items.map((i) => i.slug))] });
  const { cart, result } = await updateCart(userId, (cart) => {
    const skipped = [];
    const reduced = [];
    for (const item of items) {
      const product = bySlug.get(item.slug);
      const variant = product?.variants.find((v) => v.sku === item.sku);
      if (!variant || !isPublicVariant(variant) || variant.stock <= 0) {
        skipped.push({ slug: item.slug, sku: item.sku });
        continue;
      }
      const line = cart.items.find((l) => l.variantId.equals(variant._id));
      const wanted = (line?.quantity ?? 0) + item.quantity;
      const quantity = Math.min(wanted, CART_LIMITS.MAX_LINE_QUANTITY, variant.stock);
      if (quantity < wanted) reduced.push({ sku: variant.sku, requested: wanted, quantity });
      if (line) {
        line.set({ ...snapshot(product, variant), quantity });
      } else if (cart.items.length < CART_LIMITS.MAX_LINES) {
        cart.items.push({
          product: product._id,
          variantId: variant._id,
          ...snapshot(product, variant),
          quantity,
        });
      } else {
        skipped.push({ slug: item.slug, sku: item.sku });
      }
    }
    return { skipped, reduced };
  });
  return { ...(await toCartResponse(cart)), merge: result };
}

/**
 * POST /cart/price (public): prices a guest bag without storing anything. Same pricing as the
 * server cart; guests get no price-change warning because no earlier price is stored for them.
 */
export async function priceGuestCart({ items }) {
  const priced = await priceLines(
    items.map(({ slug, sku, quantity }) => ({ slug, sku, quantity })),
  );
  return {
    items: priced.lines.map(toPricedLineResponse),
    itemCount: priced.itemCount,
    lineCount: items.length,
    subtotal: priced.subtotal,
    currency: priced.currency,
    hasBlockingIssues: priced.hasBlockingIssues,
    hasPriceChanges: false,
    checkoutReady: false,
    updatedAt: null,
  };
}

/**
 * For order placement: the customer's cart inside the order transaction. Emptying it bumps the
 * version, so a cart change racing with checkout conflicts and is retried.
 */
export const loadCartForCheckout = (userId, session) =>
  Cart.findOne({ user: userId }).session(session);

export const emptyCartInTransaction = (cart, session) =>
  Cart.updateOne(
    { _id: cart._id },
    { $set: { items: [], expiresAt: cartExpiry() }, $inc: { __v: 1 } },
    { session },
  );
