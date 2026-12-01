import mongoose from 'mongoose';
import { VARIANT_STATUSES } from '@shop/shared/constants/catalogue';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { RELEVANCE_SORT } from '@shop/shared/schemas/storefront';
import { ApiError } from '../../lib/ApiError.js';
import { paginationMeta } from '../../lib/pagination.js';
import { Brand } from '../brands/brand.model.js';
import { Product } from '../products/product.model.js';
import {
  toPublicBrand,
  toPublicCategory,
  toPublicProduct,
  toPublicProductSummary,
} from './storefront.dto.js';
import { loadVisibility, publicProductFilter } from './storefront.visibility.js';

/**
 * Public, read-only catalogue (Phase 4, docs/API_DOCUMENTATION.md §5). Everything goes through
 * `publicProductFilter` and the storefront DTOs, so the rules for what customers can see live
 * in one place. Each request makes a fixed number of queries (no per-product lookups).
 */

const RELATED_LIMIT = 4;

const notFound = (code, what) => ApiError.notFound(code, `This ${what} does not exist.`);

// What a product card needs (no descriptions, no admin fields). `variants` is needed for prices
// and availability; it is filtered to public variants by the DTO.
const SUMMARY_FIELDS = {
  name: 1,
  slug: 1,
  type: 1,
  shortDescription: 1,
  category: 1,
  brand: 1,
  images: { $slice: 2 },
  'variants.sku': 1,
  'variants.price': 1,
  'variants.compareAtPrice': 1,
  'variants.stock': 1,
  'variants.lowStockThreshold': 1,
  'variants.status': 1,
  isFeatured: 1,
  publishedAt: 1,
};

const SORTS = {
  featured: { isFeatured: -1, publishedAt: -1, _id: -1 },
  newest: { publishedAt: -1, _id: -1 },
  price: { minPrice: 1, _id: 1 },
  '-price': { minPrice: -1, _id: -1 },
  name: { name: 1, _id: 1 },
  // Most units sold first; equal counts newest first, then by id (a stable page order).
  'best-selling': { soldCount: -1, publishedAt: -1, _id: -1 },
};

/** Public products per category, counting each product in its category and all ancestors. */
async function categoryCounts(visibility) {
  const rows = await Product.aggregate([
    { $match: publicProductFilter(visibility) },
    { $unwind: '$categoryPath' },
    { $group: { _id: '$categoryPath', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [r._id.toString(), r.count]));
}

/** GET /categories/tree: visible categories nested, siblings in the admin's order. */
export async function getCategoryTree() {
  const visibility = await loadVisibility();
  const counts = await categoryCounts(visibility);
  const nodes = new Map(
    visibility.categories.map((c) => [
      c._id.toString(),
      toPublicCategory(c, { productCount: counts.get(c._id.toString()) ?? 0, children: [] }),
    ]),
  );
  const roots = [];
  for (const category of visibility.categories) {
    const node = nodes.get(category._id.toString());
    const parent = category.parent && nodes.get(category.parent.toString());
    (parent ? parent.children : roots).push(node);
  }
  return { tree: roots, total: visibility.categories.length };
}

/** GET /categories/:slug: the category, its breadcrumbs and its visible subcategories. */
export async function getCategory(slug) {
  const visibility = await loadVisibility();
  const category = visibility.categoryBySlug.get(slug);
  if (!category) throw notFound(ERROR_CODES.CATEGORY_NOT_FOUND, 'category');
  const counts = await categoryCounts(visibility);
  const children = visibility.categories
    .filter((c) => c.parent?.equals(category._id))
    .map((c) => toPublicCategory(c, { productCount: counts.get(c._id.toString()) ?? 0 }));
  return toPublicCategory(category, {
    productCount: counts.get(category._id.toString()) ?? 0,
    children,
  });
}

async function brandCounts(visibility, brandIds) {
  if (!brandIds.length) return new Map();
  const filter = publicProductFilter(visibility);
  filter.brand = mongoose.trusted({ $in: brandIds });
  const rows = await Product.aggregate([
    { $match: filter },
    { $group: { _id: '$brand', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [r._id.toString(), r.count]));
}

/** GET /brands: active brands in the admin's order. */
export async function listBrands({ page, limit }) {
  const filter = { status: 'active' };
  const [brands, total, visibility] = await Promise.all([
    Brand.find(filter)
      .collation({ locale: 'en', strength: 2 })
      .sort({ sortOrder: 1, name: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Brand.countDocuments(filter),
    loadVisibility(),
  ]);
  const counts = await brandCounts(
    visibility,
    brands.map((b) => b._id),
  );
  return {
    brands: brands.map((b) => toPublicBrand(b, counts.get(b._id.toString()) ?? 0)),
    meta: paginationMeta({ page, limit, total }),
  };
}

export async function getBrand(slug) {
  const brand = await Brand.findOne({ slug, status: 'active' }).lean();
  if (!brand) throw notFound(ERROR_CODES.BRAND_NOT_FOUND, 'brand');
  const visibility = await loadVisibility();
  const counts = await brandCounts(visibility, [brand._id]);
  return toPublicBrand(brand, counts.get(brand._id.toString()) ?? 0);
}

const emptyPage = (page, limit) => ({
  products: [],
  meta: paginationMeta({ page, limit, total: 0 }),
});

/**
 * GET /products. Filters: q (text search), category (slug, whole subtree), brand (slug), type,
 * minPrice/maxPrice (the product's lowest visible price, minor units), inStock, featured,
 * onSale (a visible variant is priced below its compare-at price), sold (at least one unit sold
 * in an order that is not cancelled: the home page "Best sellers").
 * A filter naming a category or brand customers cannot see gives an empty page, not an error.
 */
export async function listProducts(query) {
  const {
    page,
    limit,
    q,
    category,
    brand,
    type,
    minPrice,
    maxPrice,
    inStock,
    featured,
    onSale,
    sold,
  } = query;
  const visibility = await loadVisibility();
  const filter = publicProductFilter(visibility);

  if (category) {
    const found = visibility.categoryBySlug.get(category);
    if (!found) return emptyPage(page, limit);
    filter.categoryPath = found._id;
  }
  if (brand) {
    const found = visibility.brandBySlug.get(brand);
    if (!found) return emptyPage(page, limit);
    filter.brand = found._id;
  }
  if (type) filter.type = type;
  if (featured) filter.isFeatured = true;
  if (sold) filter.soldCount = mongoose.trusted({ $gt: 0 });
  if (minPrice !== undefined || maxPrice !== undefined) {
    filter.minPrice = mongoose.trusted({
      ...(minPrice !== undefined && { $gte: minPrice }),
      ...(maxPrice !== undefined && { $lte: maxPrice }),
    });
  }
  if (inStock) {
    filter.$and.push({
      variants: mongoose.trusted({
        $elemMatch: { status: 'active', price: { $gt: 0 }, stock: { $gt: 0 } },
      }),
    });
  }
  if (onSale) {
    // $elemMatch cannot compare two fields of one element, so this uses $expr. Built here from
    // constants, never from input (sanitizeFilter would strip it otherwise). A null
    // compareAtPrice sorts below every number, so it never counts as a sale.
    filter.$and.push({
      $expr: mongoose.trusted({
        $anyElementTrue: [
          {
            $map: {
              input: '$variants',
              as: 'v',
              in: {
                $and: [
                  { $eq: ['$$v.status', VARIANT_STATUSES.ACTIVE] },
                  { $gt: ['$$v.price', 0] },
                  { $gt: ['$$v.compareAtPrice', '$$v.price'] },
                ],
              },
            },
          },
        ],
      }),
    });
  }
  const relevance = Boolean(q) && (query.sort === RELEVANCE_SORT || !query.sort);
  if (q) filter.$text = mongoose.trusted({ $search: q });

  const projection = relevance
    ? { ...SUMMARY_FIELDS, score: { $meta: 'textScore' } }
    : SUMMARY_FIELDS;
  const sort = relevance
    ? { score: { $meta: 'textScore' }, _id: -1 }
    : (SORTS[query.sort] ?? SORTS.featured);

  const [products, total] = await Promise.all([
    Product.find(filter, projection)
      .collation({ locale: 'en', strength: 2 })
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Product.countDocuments(filter),
  ]);
  return {
    products: products.map((p) => toPublicProductSummary(p, visibility)),
    meta: paginationMeta({ page, limit, total }),
  };
}

/** GET /products/:slug: 404 unless the product is publicly visible right now. */
export async function getProduct(slug) {
  const visibility = await loadVisibility();
  const product = await Product.findOne({ ...publicProductFilter(visibility), slug }).lean();
  if (!product) throw notFound(ERROR_CODES.PRODUCT_NOT_FOUND, 'product');
  return toPublicProduct(product, visibility);
}

/** GET /products/:slug/related: other visible products of the same category, newest first. */
export async function relatedProducts(slug) {
  const visibility = await loadVisibility();
  const filter = publicProductFilter(visibility);
  const product = await Product.findOne({ ...filter, slug }, { category: 1 }).lean();
  if (!product) throw notFound(ERROR_CODES.PRODUCT_NOT_FOUND, 'product');
  const related = await Product.find(
    { ...filter, category: product.category, slug: mongoose.trusted({ $ne: slug }) },
    SUMMARY_FIELDS,
  )
    .sort(SORTS.newest)
    .limit(RELATED_LIMIT)
    .lean();
  return related.map((p) => toPublicProductSummary(p, visibility));
}
