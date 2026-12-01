import { z } from 'zod';
import { CATALOGUE_LIMITS, PRODUCT_TYPES } from '../constants/catalogue.js';
import { PAGINATION } from '../constants/pagination.js';
import { paginationQuery } from './common.js';
import { slug } from './catalogue.js';

// Public catalogue contracts (Phase 4, docs/API_DOCUMENTATION.md §5). Strict: unknown query
// parameters are rejected, so nothing can be injected into the database query.

export const slugParams = z.strictObject({ slug });

/** Storefront sort orders. `best-selling`: most units sold (products.soldCount) first. */
export const PUBLIC_PRODUCT_SORTS = Object.freeze([
  'featured',
  'newest',
  'best-selling',
  'price',
  '-price',
  'name',
]);
/** Only meaningful with `q`; without it the API falls back to `featured`. */
export const RELEVANCE_SORT = 'relevance';

export const PUBLIC_PAGE_MAX = 48;

const minorUnits = z.coerce
  .number()
  .int('Use whole minor units (e.g. 1999 = 19.99)')
  .min(0)
  .max(CATALOGUE_LIMITS.MAX_PRICE);

const flag = z.enum(['true']).transform(() => true);

export const publicProductListQuery = z
  .strictObject({
    page: paginationQuery.shape.page,
    limit: z.coerce.number().int().min(1).max(PUBLIC_PAGE_MAX).default(PAGINATION.DEFAULT_LIMIT),
    // Words to search (text index over name, tags, SKUs and short description).
    q: z.string().trim().min(1).max(100).optional(),
    // Category slug: matches the category and everything below it.
    category: slug.optional(),
    brand: slug.optional(),
    type: z.enum(Object.values(PRODUCT_TYPES)).optional(),
    minPrice: minorUnits.optional(),
    maxPrice: minorUnits.optional(),
    inStock: flag.optional(),
    featured: flag.optional(),
    // At least one visible variant has a compare-at price above its price (home "Flash sale").
    onSale: flag.optional(),
    // At least one unit sold (orders that are not cancelled): the home page "Best sellers".
    sold: flag.optional(),
    sort: z.enum([...PUBLIC_PRODUCT_SORTS, RELEVANCE_SORT]).optional(),
  })
  .refine((q) => q.minPrice === undefined || q.maxPrice === undefined || q.minPrice <= q.maxPrice, {
    message: 'minPrice must not be above maxPrice',
    path: ['minPrice'],
  });

export const publicBrandListQuery = z.strictObject({
  page: paginationQuery.shape.page,
  limit: paginationQuery.shape.limit,
});
