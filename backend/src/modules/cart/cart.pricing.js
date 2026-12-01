import mongoose from 'mongoose';
import { STOCK_STATUSES, stockStatus } from '@shop/shared/constants/catalogue';
import {
  BLOCKING_CART_ISSUES,
  CART_ISSUES,
  CART_LIMITS,
  STORE_CURRENCY,
} from '@shop/shared/constants/commerce';
import { Product } from '../products/product.model.js';
import { toPublicImage } from '../storefront/storefront.dto.js';
import {
  isPublicVariant,
  loadVisibility,
  publicProductFilter,
} from '../storefront/storefront.visibility.js';

/**
 * The one place cart lines are priced (Phases 5–6): the server cart, the guest bag
 * (POST /cart/price), the checkout quote and order placement all call `priceLines`, so what the
 * customer sees and what an order charges cannot drift apart. Prices, stock and eligibility
 * always come from the catalogue as it is now, through the storefront visibility rules
 * (ADR-017): a product hidden from the shop cannot be bought either.
 *
 * Money is integer minor units; there is no floating-point arithmetic here.
 */

const valuesOf = (map) => (map instanceof Map ? Object.fromEntries(map) : { ...(map ?? {}) });

export const variantLabel = (optionValues) => Object.values(valuesOf(optionValues)).join(' / ');

const PRODUCT_FIELDS = {
  name: 1,
  slug: 1,
  images: 1,
  variants: 1,
};

/**
 * Loads the publicly visible products among `ids` (ObjectIds) and/or `slugs`, keyed both ways.
 * Pass `session` to read inside a transaction (order placement).
 */
export async function loadSellableProducts({ ids = [], slugs = [] }, { session = null } = {}) {
  if (!ids.length && !slugs.length) return { byId: new Map(), bySlug: new Map() };
  const visibility = await loadVisibility();
  const or = [];
  if (ids.length) or.push({ _id: mongoose.trusted({ $in: ids }) });
  if (slugs.length) or.push({ slug: mongoose.trusted({ $in: slugs }) });
  const filter = publicProductFilter(visibility);
  filter.$and = [...filter.$and, { $or: or }];
  const products = await Product.find(filter, PRODUCT_FIELDS).session(session).lean();
  return {
    byId: new Map(products.map((p) => [p._id.toString(), p])),
    bySlug: new Map(products.map((p) => [p.slug, p])),
  };
}

const issue = (code, message, extra = {}) => ({ code, message, ...extra });

/**
 * Prices one line. `line`: `{ quantity, seenPrice? }` plus the variant to look for, as
 * `variantId` (server cart) or `sku` (guest bag). `product`: the sellable product or undefined.
 * Returns the variant's live figures and what needs the customer's attention.
 */
export function priceLine(line, product) {
  const variant = product?.variants.find((v) =>
    line.variantId ? v._id.equals(line.variantId) : v.sku === line.sku,
  );
  if (!product || !variant || !isPublicVariant(variant)) {
    return {
      product: product ?? null,
      variant: null,
      available: false,
      unitPrice: null,
      compareAtPrice: null,
      availability: STOCK_STATUSES.OUT_OF_STOCK,
      stockLeft: null,
      maxQuantity: 0,
      quantity: line.quantity,
      lineTotal: 0,
      issues: [issue(CART_ISSUES.UNAVAILABLE, 'This item is no longer available.')],
    };
  }
  const status = stockStatus(variant.stock, variant.lowStockThreshold);
  const maxQuantity = Math.max(0, Math.min(variant.stock, CART_LIMITS.MAX_LINE_QUANTITY));
  const issues = [];
  if (variant.stock <= 0) {
    issues.push(issue(CART_ISSUES.OUT_OF_STOCK, 'This item is out of stock.'));
  } else if (variant.stock < line.quantity) {
    issues.push(
      issue(
        CART_ISSUES.INSUFFICIENT_STOCK,
        `Only ${variant.stock} left: lower the quantity to continue.`,
        { available: variant.stock },
      ),
    );
  }
  if (typeof line.seenPrice === 'number' && line.seenPrice !== variant.price) {
    issues.push(
      issue(
        CART_ISSUES.PRICE_CHANGED,
        variant.price > line.seenPrice ? 'The price has gone up.' : 'The price has gone down.',
        { previousPrice: line.seenPrice, currentPrice: variant.price },
      ),
    );
  }
  const purchasable = variant.stock > 0;
  return {
    product,
    variant,
    available: true,
    unitPrice: variant.price,
    compareAtPrice:
      variant.compareAtPrice !== null && variant.compareAtPrice > variant.price
        ? variant.compareAtPrice
        : null,
    availability: status,
    stockLeft: status === STOCK_STATUSES.LOW_STOCK ? variant.stock : null,
    maxQuantity,
    quantity: line.quantity,
    lineTotal: purchasable ? variant.price * line.quantity : 0,
    issues,
  };
}

/** The display image of a variant: its own image, else the product's first. */
export function lineImage(product, variant) {
  if (!product) return null;
  const own = variant?.image && product.images.find((img) => img._id.equals(variant.image));
  const image = own ?? product.images[0];
  return image ? { url: image.url, alt: image.alt ?? '' } : null;
}

/**
 * Prices a list of lines. Each `line` carries what to look up (`product` id + `variantId`, or
 * `slug` + `sku`), the quantity and optionally `seenPrice`. Returns the priced lines (same
 * order) and the totals over the lines that can be bought.
 */
export async function priceLines(lines, { session = null } = {}) {
  const ids = [...new Set(lines.filter((l) => l.product).map((l) => l.product.toString()))].map(
    (id) => new mongoose.Types.ObjectId(id),
  );
  const slugs = [...new Set(lines.filter((l) => !l.product).map((l) => l.slug))];
  const { byId, bySlug } = await loadSellableProducts({ ids, slugs }, { session });
  const priced = lines.map((line) => {
    const product = line.product ? byId.get(line.product.toString()) : bySlug.get(line.slug);
    return { line, ...priceLine(line, product) };
  });
  const subtotal = priced.reduce((sum, p) => sum + p.lineTotal, 0);
  const itemCount = priced.reduce((sum, p) => sum + p.quantity, 0);
  const issues = priced.flatMap((p) => p.issues);
  return {
    lines: priced,
    subtotal,
    itemCount,
    currency: STORE_CURRENCY,
    hasBlockingIssues: issues.some((i) => BLOCKING_CART_ISSUES.includes(i.code)),
    hasPriceChanges: issues.some((i) => i.code === CART_ISSUES.PRICE_CHANGED),
  };
}

/**
 * Public shape of a priced line (cart, guest bag, checkout). `line` may be a cart line (with
 * snapshots) or a guest line. No database ids except the cart line's own `id`.
 */
export function toPricedLineResponse(p) {
  const { line, product, variant } = p;
  return {
    ...(line._id && { id: line._id.toString() }),
    slug: product?.slug ?? line.slug,
    sku: variant?.sku ?? line.sku,
    name: product?.name ?? line.name ?? null,
    image: variant
      ? lineImage(product, variant)
      : line.image?.url
        ? toPublicImage(line.image)
        : null,
    optionValues: valuesOf(variant?.optionValues ?? line.optionValues),
    variantLabel: variantLabel(variant?.optionValues ?? line.optionValues),
    quantity: p.quantity,
    unitPrice: p.unitPrice,
    compareAtPrice: p.compareAtPrice,
    lineTotal: p.lineTotal,
    available: p.available,
    availability: p.availability,
    stockLeft: p.stockLeft,
    maxQuantity: p.maxQuantity,
    issues: p.issues,
  };
}
