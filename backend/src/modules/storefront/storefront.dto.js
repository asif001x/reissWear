import { STOCK_STATUSES, stockStatus } from '@shop/shared/constants/catalogue';
import { CART_MAX_LINE_QUANTITY } from '@shop/shared/constants/catalogue';
import { isPublicVariant } from './storefront.visibility.js';

/**
 * Public response shapes (Phase 4). Built field by field (an allowlist), never by spreading a
 * document, so a new internal field can never leak. Public identifiers are slugs (products,
 * categories, brands) and SKUs (variants): no database ids, no cost prices, no stock
 * thresholds, statuses, authors, audit or inventory records.
 */

const valuesOf = (variant) =>
  variant.optionValues instanceof Map
    ? Object.fromEntries(variant.optionValues)
    : { ...(variant.optionValues ?? {}) };

export const toPublicImage = (image) =>
  image
    ? {
        url: image.url,
        alt: image.alt ?? '',
        width: image.width ?? null,
        height: image.height ?? null,
      }
    : null;

const ref = (doc) => (doc ? { name: doc.name, slug: doc.slug } : null);

/**
 * Availability without exposing stock levels: an exact count only when it is low ("only 3
 * left"), and how many one bag line may hold.
 */
function availability(variant) {
  const status = stockStatus(variant.stock, variant.lowStockThreshold);
  return {
    availability: status,
    stockLeft: status === STOCK_STATUSES.LOW_STOCK ? variant.stock : null,
    maxQuantity: Math.max(0, Math.min(variant.stock, CART_MAX_LINE_QUANTITY)),
  };
}

export function toPublicVariant(variant, product) {
  const image = variant.image && product.images.find((img) => img._id.equals(variant.image));
  return {
    sku: variant.sku,
    optionValues: valuesOf(variant),
    price: variant.price,
    compareAtPrice:
      variant.compareAtPrice !== null && variant.compareAtPrice > variant.price
        ? variant.compareAtPrice
        : null,
    ...availability(variant),
    image: toPublicImage(image),
  };
}

/** The cheapest visible variant decides the card's price and sale badge. */
function cheapest(variants) {
  return variants.reduce((best, v) => (!best || v.price < best.price ? v : best), null);
}

/** Product card (lists, rails, search results). */
export function toPublicProductSummary(product, visibility) {
  const variants = product.variants.filter(isPublicVariant);
  const low = cheapest(variants);
  const prices = variants.map((v) => v.price);
  const inStock = variants.some((v) => v.stock > 0);
  // One-click "add to bag" only makes sense when there is nothing to choose.
  const single = variants.length === 1 && variants[0].stock > 0 ? variants[0] : null;
  return {
    name: product.name,
    slug: product.slug,
    type: product.type,
    shortDescription: product.shortDescription ?? '',
    category: ref(visibility.categoryById.get(product.category?.toString())),
    brand: ref(visibility.brandById.get(product.brand?.toString())),
    image: toPublicImage(product.images[0]),
    hoverImage: toPublicImage(product.images[1]),
    price: Math.min(...prices),
    maxPrice: Math.max(...prices),
    compareAtPrice:
      low.compareAtPrice !== null && low.compareAtPrice > low.price ? low.compareAtPrice : null,
    inStock,
    variantCount: variants.length,
    quickAdd: single
      ? { sku: single.sku, maxQuantity: Math.min(single.stock, CART_MAX_LINE_QUANTITY) }
      : null,
    isFeatured: Boolean(product.isFeatured),
    publishedAt: product.publishedAt ?? null,
  };
}

/** Option values that at least one visible variant uses, in the admin's order. */
function usedOptions(product, variants) {
  return product.options
    .map((option) => ({
      name: option.name,
      values: option.values.filter((value) =>
        variants.some((v) => valuesOf(v)[option.name] === value),
      ),
    }))
    .filter((option) => option.values.length);
}

/** Product page. */
export function toPublicProduct(product, visibility) {
  const variants = product.variants.filter(isPublicVariant);
  const category = visibility.categoryById.get(product.category?.toString());
  return {
    ...toPublicProductSummary(product, visibility),
    description: product.description ?? '',
    tags: [...(product.tags ?? [])],
    category: {
      ...ref(category),
      ancestors: (category?.ancestors ?? []).map((a) => ({ name: a.name, slug: a.slug })),
    },
    images: product.images.map(toPublicImage),
    options: usedOptions(product, variants),
    variants: variants.map((v) => toPublicVariant(v, product)),
    seo: {
      title: product.seo?.title || product.name,
      description: product.seo?.description || product.shortDescription || '',
    },
  };
}

export function toPublicCategory(category, { productCount = 0, children } = {}) {
  return {
    name: category.name,
    slug: category.slug,
    description: category.description ?? '',
    image: category.image
      ? {
          url: category.image.url,
          width: category.image.width ?? null,
          height: category.image.height ?? null,
        }
      : null,
    level: category.level,
    ancestors: category.ancestors.map((a) => ({ name: a.name, slug: a.slug })),
    productCount,
    seo: {
      title: category.seo?.title || category.name,
      description: category.seo?.description || category.description || '',
    },
    ...(children ? { children } : {}),
  };
}

export function toPublicBrand(brand, productCount = 0) {
  return {
    name: brand.name,
    slug: brand.slug,
    description: brand.description ?? '',
    website: brand.website ?? null,
    logo: brand.logo
      ? { url: brand.logo.url, width: brand.logo.width ?? null, height: brand.logo.height ?? null }
      : null,
    productCount,
    seo: {
      title: brand.seo?.title || brand.name,
      description: brand.seo?.description || brand.description || '',
    },
  };
}
