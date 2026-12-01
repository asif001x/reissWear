import mongoose from 'mongoose';
import {
  CATALOGUE_STATUSES,
  PRODUCT_STATUSES,
  VARIANT_STATUSES,
} from '@shop/shared/constants/catalogue';
import { Brand } from '../brands/brand.model.js';
import { Category } from '../categories/category.model.js';

/**
 * The one definition of "publicly visible" (Phase 4). The admin publishing rules
 * (products.service `publishingIssues`) decide when a product may become active; these filters
 * re-check what can change afterwards, so a product disappears from the shop as soon as one
 * condition stops holding (its category or brand was deactivated, ...), without a background job.
 *
 * - category: active, and every ancestor active (an inactive parent hides its whole subtree)
 * - brand: active (only checked when the product has one)
 * - product: `active`, not deleted, at least one image, at least one active variant priced
 *   above zero. Inactive variants are never returned (storefront.dto).
 */

const ACTIVE = CATALOGUE_STATUSES.ACTIVE;

/** Active categories whose ancestors are all active, and active brands. */
export async function loadVisibility() {
  const [categories, brands] = await Promise.all([
    Category.find(
      {},
      {
        name: 1,
        slug: 1,
        description: 1,
        parent: 1,
        ancestors: 1,
        level: 1,
        image: 1,
        status: 1,
        sortOrder: 1,
        seo: 1,
      },
    )
      .sort({ level: 1, sortOrder: 1, name: 1, _id: 1 })
      .lean(),
    Brand.find({ status: ACTIVE }, { name: 1, slug: 1 }).lean(),
  ]);
  const status = new Map(categories.map((c) => [c._id.toString(), c.status]));
  const visibleCategories = categories.filter(
    (c) => c.status === ACTIVE && c.ancestors.every((a) => status.get(a._id.toString()) === ACTIVE),
  );
  return {
    categories: visibleCategories,
    categoryById: new Map(visibleCategories.map((c) => [c._id.toString(), c])),
    categoryBySlug: new Map(visibleCategories.map((c) => [c.slug, c])),
    brandById: new Map(brands.map((b) => [b._id.toString(), b])),
    brandBySlug: new Map(brands.map((b) => [b.slug, b])),
  };
}

/**
 * Mongo filter matching publicly visible products. Operators are built here from database
 * values and marked trusted (`sanitizeFilter` is on); nothing comes from the request.
 * Works for `find` and as an aggregation `$match`.
 */
export function publicProductFilter(visibility) {
  const categoryIds = [...visibility.categoryById.values()].map((c) => c._id);
  const brandIds = [...visibility.brandById.values()].map((b) => b._id);
  return {
    status: PRODUCT_STATUSES.ACTIVE,
    deletedAt: null,
    category: mongoose.trusted({ $in: categoryIds }),
    'images.0': mongoose.trusted({ $exists: true }),
    variants: mongoose.trusted({
      $elemMatch: { status: VARIANT_STATUSES.ACTIVE, price: { $gt: 0 } },
    }),
    $and: [{ $or: [{ brand: null }, { brand: mongoose.trusted({ $in: brandIds }) }] }],
  };
}

/** A variant customers can see and choose. */
export const isPublicVariant = (variant) =>
  variant.status === VARIANT_STATUSES.ACTIVE && variant.price > 0;
