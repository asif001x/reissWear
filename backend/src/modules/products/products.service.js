import mongoose from 'mongoose';
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES } from '@shop/shared/constants/audit';
import {
  CATALOGUE_LIMITS,
  CATALOGUE_STATUSES,
  PRODUCT_STATUSES,
  PRODUCT_TYPES,
  VARIANT_STATUSES,
  stockStatus,
} from '@shop/shared/constants/catalogue';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { toSlug } from '@shop/shared/schemas/catalogue';
import { ApiError } from '../../lib/ApiError.js';
import { mapDuplicateKey } from '../../lib/duplicateKey.js';
import { escapeRegex } from '../../lib/escapeRegex.js';
import { paginationMeta } from '../../lib/pagination.js';
import { inTransaction } from '../../lib/transaction.js';
import * as audit from '../audit/audit.service.js';
import { Brand } from '../brands/brand.model.js';
import { lockBrandForAssignment } from '../brands/brands.service.js';
import { Category } from '../categories/category.model.js';
import { categoryForAssignment } from '../categories/categories.service.js';
import { Product } from './product.model.js';

/**
 * Product management (Phase 3). Invariants kept here, inside each change's transaction:
 * - only `draft` → `active` after the publishing rules pass (`publishingIssues`), and an active
 *   product must keep passing them: a change that would break one is refused (422)
 * - `simple` products have exactly one variant and no options; `variable` products have one
 *   variant per combination of option values (variants.service)
 * - stock is never written here; denormalised prices and stock are recomputed on every change
 * - deleting is a soft delete of a draft or archived product
 * Every change is audited in its transaction (ADR-015).
 */

const { ObjectId } = mongoose.Types;

export const productTarget = (id) => ({ targetType: AUDIT_TARGET_TYPES.PRODUCT, targetId: id });

export const productNotFound = () =>
  ApiError.notFound(ERROR_CODES.PRODUCT_NOT_FOUND, 'Product not found');

const refNotFound = (code, field, message) =>
  new ApiError(404, code, message, [{ path: `body.${field}`, message }]);

export const stateConflict = (message) =>
  ApiError.conflict(ERROR_CODES.PRODUCT_STATE_CONFLICT, message);

export const PRODUCT_DUPLICATES = {
  slug: ['body.slug', 'This slug is already used by another product'],
  'variants.sku': ['body.sku', 'This SKU is already used by another product'],
};

/** A product that exists and is not deleted. */
export async function findProduct(productId, session = null) {
  const product = await Product.findOne({ _id: productId, deletedAt: null }).session(session);
  if (!product) throw productNotFound();
  return product;
}

const optionValuesObject = (values) =>
  values instanceof Map ? Object.fromEntries(values) : { ...(values ?? {}) };

/** Recomputes the denormalised price range (active variants) and total stock (all variants). */
export function refreshDerived(product) {
  const active = product.variants.filter((v) => v.status === VARIANT_STATUSES.ACTIVE);
  const prices = active.map((v) => v.price);
  product.minPrice = prices.length ? Math.min(...prices) : null;
  product.maxPrice = prices.length ? Math.max(...prices) : null;
  product.totalStock = product.variants.reduce((sum, v) => sum + v.stock, 0);
}

/**
 * Everything that stops the product from being active, as `{ path, message }` (empty = ready).
 * `category` and `brand` are the loaded documents (status matters).
 */
export function publishingIssues(product, { category, brand }) {
  const issues = [];
  const add = (path, message) => issues.push({ path, message });
  if (!product.category) add('categoryId', 'Choose a category');
  else if (!category) add('categoryId', 'The category no longer exists');
  else if (category.status !== CATALOGUE_STATUSES.ACTIVE)
    add('categoryId', 'The category is inactive');
  if (product.brand && (!brand || brand.status !== CATALOGUE_STATUSES.ACTIVE)) {
    add('brandId', 'The brand is inactive');
  }
  if (!product.images.length) add('images', 'Add at least one image');
  if (product.type === PRODUCT_TYPES.VARIABLE && !product.options.length) {
    add('options', 'Add at least one option (e.g. Size)');
  }
  if (product.type === PRODUCT_TYPES.SIMPLE && product.variants.length > 1) {
    add('variants', 'A simple product has exactly one variant');
  }
  const active = product.variants.filter((v) => v.status === VARIANT_STATUSES.ACTIVE);
  if (!active.length) add('variants', 'Add at least one active variant with a price');
  for (const variant of active) {
    if (!(variant.price > 0)) add('variants', `Variant ${variant.sku} needs a price above zero`);
  }
  return issues;
}

async function relationsOf(product, session = null) {
  const [category, brand] = await Promise.all([
    product.category
      ? Category.findById(product.category, { name: 1, slug: 1, status: 1, ancestors: 1 })
          .session(session)
          .lean()
      : null,
    product.brand
      ? Brand.findById(product.brand, { name: 1, slug: 1, status: 1 }).session(session).lean()
      : null,
  ]);
  return { category, brand };
}

/**
 * Refuses (422 PRODUCT_NOT_PUBLISHABLE, with every issue in `details`) when an active product
 * would not pass the publishing rules after a change.
 */
export async function assertPublishableIfActive(product, session) {
  if (product.status !== PRODUCT_STATUSES.ACTIVE) return;
  const issues = publishingIssues(product, await relationsOf(product, session));
  if (issues.length) {
    throw new ApiError(
      422,
      ERROR_CODES.PRODUCT_NOT_PUBLISHABLE,
      'This product cannot be active: fix the listed problems first',
      issues,
    );
  }
}

const refOf = (doc) =>
  doc ? { id: doc._id.toString(), name: doc.name, slug: doc.slug, status: doc.status } : null;

export const toPublicVariant = (v) => ({
  id: v._id.toString(),
  sku: v.sku,
  optionValues: optionValuesObject(v.optionValues),
  price: v.price,
  compareAtPrice: v.compareAtPrice ?? null,
  costPrice: v.costPrice ?? null,
  stock: v.stock,
  lowStockThreshold: v.lowStockThreshold ?? null,
  stockStatus: stockStatus(v.stock, v.lowStockThreshold),
  imageId: v.image?.toString() ?? null,
  status: v.status,
  createdAt: v.createdAt,
  updatedAt: v.updatedAt,
});

export const toPublicImage = (image) => ({
  id: image._id.toString(),
  mediaId: image.media.toString(),
  url: image.url,
  alt: image.alt ?? '',
  width: image.width ?? null,
  height: image.height ?? null,
});

/** Stock summary over all variants: how many are low or out of stock. */
function stockSummary(product) {
  const statuses = product.variants.map((v) => stockStatus(v.stock, v.lowStockThreshold));
  return {
    low: statuses.filter((s) => s === 'low_stock').length,
    out: statuses.filter((s) => s === 'out_of_stock').length,
  };
}

/** List row: no descriptions, no per-variant details. */
export const toProductSummary = (product, { category, brand } = {}) => ({
  id: product._id.toString(),
  name: product.name,
  slug: product.slug,
  type: product.type,
  status: product.status,
  category: refOf(category),
  brand: refOf(brand),
  image: product.images[0] ? toPublicImage(product.images[0]) : null,
  variantCount: product.variants.length,
  skus: product.variants.slice(0, 3).map((v) => v.sku),
  minPrice: product.minPrice ?? null,
  maxPrice: product.maxPrice ?? null,
  totalStock: product.totalStock ?? 0,
  // Units sold in orders that are not cancelled (productSales.service.js).
  soldCount: product.soldCount ?? 0,
  stock: stockSummary(product),
  isFeatured: Boolean(product.isFeatured),
  publishedAt: product.publishedAt ?? null,
  createdAt: product.createdAt,
  updatedAt: product.updatedAt,
});

/** The full admin product, with the publishing checklist. */
export function toPublicProduct(product, relations) {
  const issues = publishingIssues(product, relations);
  return {
    ...toProductSummary(product, relations),
    category: relations.category
      ? {
          ...refOf(relations.category),
          ancestors: (relations.category.ancestors ?? []).map((a) => ({
            id: a._id.toString(),
            name: a.name,
            slug: a.slug,
          })),
        }
      : null,
    shortDescription: product.shortDescription ?? '',
    description: product.description ?? '',
    tags: [...product.tags],
    images: product.images.map(toPublicImage),
    options: product.options.map((o) => ({ name: o.name, values: [...o.values] })),
    variants: product.variants.map(toPublicVariant),
    seo: { title: product.seo?.title ?? '', description: product.seo?.description ?? '' },
    publishing: { ready: issues.length === 0, issues },
    createdBy: product.createdBy?.toString() ?? null,
    updatedBy: product.updatedBy?.toString() ?? null,
  };
}

export async function publicProduct(product, session = null) {
  return toPublicProduct(product, await relationsOf(product, session));
}

const SORTS = {
  '-updatedAt': { updatedAt: -1, _id: -1 },
  '-createdAt': { createdAt: -1, _id: -1 },
  name: { name: 1, _id: 1 },
  '-name': { name: -1, _id: -1 },
  minPrice: { minPrice: 1, _id: 1 },
  '-minPrice': { minPrice: -1, _id: -1 },
};

// `sanitizeFilter` is on: operators are built here from validated values, never from input.
const LOW_STOCK = mongoose.trusted({
  $gt: [
    {
      $size: {
        $filter: {
          input: '$variants',
          cond: {
            $and: [
              { $gt: ['$$this.stock', 0] },
              {
                $lte: [
                  '$$this.stock',
                  {
                    $ifNull: [
                      '$$this.lowStockThreshold',
                      CATALOGUE_LIMITS.DEFAULT_LOW_STOCK_THRESHOLD,
                    ],
                  },
                ],
              },
            ],
          },
        },
      },
    },
    0,
  ],
});

/**
 * Admin list (deleted products excluded). Filters: q (name or slug contains, or exact SKU),
 * status, categoryId (its whole subtree), brandId, type, stock (`in`, `low`: any variant at or
 * below its threshold, `out`: has variants and none in stock).
 */
export async function listProducts({
  page,
  limit,
  q,
  status,
  categoryId,
  brandId,
  type,
  stock,
  sort,
}) {
  const filter = { deletedAt: null };
  if (status) filter.status = status;
  if (type) filter.type = type;
  if (categoryId) filter.categoryPath = categoryId;
  if (brandId) filter.brand = brandId;
  if (q) {
    const pattern = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: pattern }, { slug: pattern }, { 'variants.sku': q.toUpperCase() }];
  }
  if (stock === 'in') filter.totalStock = mongoose.trusted({ $gt: 0 });
  if (stock === 'out') {
    filter.totalStock = 0;
    filter['variants.0'] = mongoose.trusted({ $exists: true });
  }
  if (stock === 'low') filter.$expr = LOW_STOCK;

  const [products, total] = await Promise.all([
    Product.find(filter)
      .collation({ locale: 'en', strength: 2 })
      .sort(SORTS[sort] ?? SORTS['-updatedAt'])
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Product.countDocuments(filter),
  ]);
  const ids = (key) => [...new Set(products.map((p) => p[key]?.toString()).filter(Boolean))];
  const byId = async (Model, list) =>
    list.length
      ? Object.fromEntries(
          (
            await Model.find(
              { _id: mongoose.trusted({ $in: list.map((id) => new ObjectId(id)) }) },
              { name: 1, slug: 1, status: 1 },
            ).lean()
          ).map((doc) => [doc._id.toString(), doc]),
        )
      : {};
  const [categories, brands] = await Promise.all([
    byId(Category, ids('category')),
    byId(Brand, ids('brand')),
  ]);
  return {
    products: products.map((p) =>
      toProductSummary(p, {
        category: categories[p.category?.toString()],
        brand: brands[p.brand?.toString()],
      }),
    ),
    meta: paginationMeta({ page, limit, total }),
  };
}

export async function getProduct(productId) {
  return publicProduct(await findProduct(productId));
}

/** Category or brand assignment: locks the target (see categories.service) and validates it. */
async function assignRelations(product, changes, session) {
  if (changes.categoryId !== undefined) {
    if (changes.categoryId === null) {
      product.category = null;
      product.categoryPath = [];
    } else if (String(changes.categoryId) !== String(product.category ?? '')) {
      const { category, categoryPath } = await categoryForAssignment(
        changes.categoryId,
        session,
        refNotFound(ERROR_CODES.CATEGORY_NOT_FOUND, 'categoryId', 'The category does not exist'),
      );
      product.category = category._id;
      product.categoryPath = categoryPath;
    }
  }
  if (changes.brandId !== undefined) {
    if (changes.brandId === null) {
      product.brand = null;
    } else if (String(changes.brandId) !== String(product.brand ?? '')) {
      const brand = await lockBrandForAssignment(
        changes.brandId,
        session,
        refNotFound(ERROR_CODES.BRAND_NOT_FOUND, 'brandId', 'The brand does not exist'),
      );
      product.brand = brand._id;
    }
  }
}

/** For audit entries. Long texts are recorded as "changed", not copied. */
const snapshot = (p) => ({
  name: p.name,
  slug: p.slug,
  type: p.type,
  categoryId: p.category?.toString() ?? null,
  brandId: p.brand?.toString() ?? null,
  tags: [...p.tags],
  options: p.options.map((o) => ({ name: o.name, values: [...o.values] })),
  isFeatured: Boolean(p.isFeatured),
  seo: { title: p.seo?.title ?? '', description: p.seo?.description ?? '' },
  shortDescription: p.shortDescription ?? '',
  description: p.description ?? '',
});
const TEXT_FIELDS = new Set(['shortDescription', 'description']);

/** New products are drafts. */
export async function createProduct(actor, body, context = null) {
  const type = body.type ?? PRODUCT_TYPES.SIMPLE;
  if (type === PRODUCT_TYPES.SIMPLE && body.options?.length) {
    const message = 'Simple products have no options. Choose "Variable" to add options.';
    throw ApiError.badRequest(ERROR_CODES.VALIDATION_ERROR, message, [
      { path: 'body.options', message },
    ]);
  }
  try {
    const product = await inTransaction(async (session) => {
      const draft = new Product({
        name: body.name,
        slug: body.slug ?? toSlug(body.name),
        type,
        status: PRODUCT_STATUSES.DRAFT,
        shortDescription: body.shortDescription ?? '',
        description: body.description ?? '',
        tags: body.tags ?? [],
        options: type === PRODUCT_TYPES.VARIABLE ? (body.options ?? []) : [],
        isFeatured: body.isFeatured ?? false,
        seo: body.seo ?? {},
        createdBy: actor.id,
        updatedBy: actor.id,
      });
      await assignRelations(draft, body, session);
      await draft.save({ session });
      const { description, shortDescription, ...recorded } = snapshot(draft);
      await audit.record(
        {
          action: AUDIT_ACTIONS.PRODUCT_CREATED,
          actor,
          ...productTarget(draft._id),
          metadata: {
            ...recorded,
            hasDescription: Boolean(description || shortDescription),
          },
          context,
        },
        { session },
      );
      return draft;
    });
    return publicProduct(product);
  } catch (err) {
    throw mapDuplicateKey(err, PRODUCT_DUPLICATES);
  }
}

/** "Size: M" problems of one variant against the product's options, or null. */
export function optionValuesProblem(options, values) {
  const names = options.map((o) => o.name);
  const keys = Object.keys(values);
  const missing = names.filter((name) => !keys.includes(name));
  if (missing.length) return `Choose a value for ${missing.join(', ')}`;
  const extra = keys.filter((key) => !names.includes(key));
  if (extra.length) return `${extra.join(', ')} is not an option of this product`;
  for (const option of options) {
    if (!option.values.includes(values[option.name])) {
      return `"${values[option.name]}" is not a value of ${option.name}`;
    }
  }
  return null;
}

const STATUS_EVENTS = {
  [`${PRODUCT_STATUSES.DRAFT}>${PRODUCT_STATUSES.ACTIVE}`]: AUDIT_ACTIONS.PRODUCT_PUBLISHED,
  [`${PRODUCT_STATUSES.ARCHIVED}>${PRODUCT_STATUSES.ACTIVE}`]: AUDIT_ACTIONS.PRODUCT_PUBLISHED,
  [`${PRODUCT_STATUSES.ACTIVE}>${PRODUCT_STATUSES.DRAFT}`]: AUDIT_ACTIONS.PRODUCT_UNPUBLISHED,
  [`${PRODUCT_STATUSES.ACTIVE}>${PRODUCT_STATUSES.ARCHIVED}`]: AUDIT_ACTIONS.PRODUCT_ARCHIVED,
  [`${PRODUCT_STATUSES.DRAFT}>${PRODUCT_STATUSES.ARCHIVED}`]: AUDIT_ACTIONS.PRODUCT_ARCHIVED,
  [`${PRODUCT_STATUSES.ARCHIVED}>${PRODUCT_STATUSES.DRAFT}`]: AUDIT_ACTIONS.PRODUCT_RESTORED,
};

const SIMPLE_FIELDS = ['name', 'slug', 'shortDescription', 'description', 'tags', 'isFeatured'];

/**
 * Partial update, including the status (publish, unpublish, archive, restore). The resulting
 * product is checked against the publishing rules if it is (or becomes) active.
 */
export async function updateProduct(actor, productId, changes, context = null) {
  try {
    const product = await inTransaction(async (session) => {
      const current = await findProduct(productId, session);
      const before = snapshot(current);
      const statusBefore = current.status;

      const type = changes.type ?? current.type;
      if (type !== current.type) {
        if (current.variants.length) {
          throw stateConflict('Remove all variants before changing the product type');
        }
        current.type = type;
        if (type === PRODUCT_TYPES.SIMPLE) current.options = [];
      }
      if (changes.options !== undefined) {
        if (type === PRODUCT_TYPES.SIMPLE && changes.options.length) {
          const message = 'Simple products have no options. Choose "Variable" to add options.';
          throw ApiError.badRequest(ERROR_CODES.VALIDATION_ERROR, message, [
            { path: 'body.options', message },
          ]);
        }
        const broken = current.variants
          .map((v) => [
            v.sku,
            optionValuesProblem(changes.options, optionValuesObject(v.optionValues)),
          ])
          .filter(([, problem]) => problem);
        if (broken.length) {
          throw ApiError.conflict(
            ERROR_CODES.OPTIONS_IN_USE,
            'Some variants use option values this change removes. Update or remove those variants first.',
            broken.map(([sku, problem]) => ({
              path: 'body.options',
              message: `${sku}: ${problem}`,
            })),
          );
        }
        current.options = changes.options;
      }
      for (const field of SIMPLE_FIELDS) {
        if (changes[field] !== undefined) current[field] = changes[field];
      }
      if (changes.seo) current.seo = { ...before.seo, ...changes.seo };
      await assignRelations(current, changes, session);

      if (changes.status !== undefined && changes.status !== statusBefore) {
        current.status = changes.status;
        if (changes.status === PRODUCT_STATUSES.ACTIVE) current.publishedAt ??= new Date();
      }
      await assertPublishableIfActive(current, session);

      const after = snapshot(current);
      const changed = Object.keys(after).filter(
        (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
      );
      const statusChanged = current.status !== statusBefore;
      if (!changed.length && !statusChanged) return current;

      current.updatedBy = actor.id;
      await current.save({ session });

      if (changed.length) {
        const pick = (source) =>
          Object.fromEntries(
            changed.filter((key) => !TEXT_FIELDS.has(key)).map((key) => [key, source[key]]),
          );
        await audit.record(
          {
            action: AUDIT_ACTIONS.PRODUCT_UPDATED,
            actor,
            ...productTarget(current._id),
            metadata: { slug: current.slug, changed, before: pick(before), after: pick(after) },
            context,
          },
          { session },
        );
      }
      if (statusChanged) {
        await audit.record(
          {
            action: STATUS_EVENTS[`${statusBefore}>${current.status}`],
            actor,
            ...productTarget(current._id),
            metadata: {
              slug: current.slug,
              before: { status: statusBefore },
              after: { status: current.status },
            },
            context,
          },
          { session },
        );
      }
      return current;
    });
    return publicProduct(product);
  } catch (err) {
    throw mapDuplicateKey(err, PRODUCT_DUPLICATES);
  }
}

/**
 * Soft delete: the product disappears from the admin and can never be public again, but order
 * history and inventory movements keep pointing at it. Active products must be unpublished or
 * archived first, so nothing disappears from the shop by accident.
 */
export async function deleteProduct(actor, productId, context = null) {
  await inTransaction(async (session) => {
    const product = await findProduct(productId, session);
    if (product.status === PRODUCT_STATUSES.ACTIVE) {
      throw stateConflict('Unpublish or archive this product before deleting it');
    }
    const statusBefore = product.status;
    product.deletedAt = new Date();
    product.status = PRODUCT_STATUSES.ARCHIVED;
    product.updatedBy = actor.id;
    await product.save({ session });
    await audit.record(
      {
        action: AUDIT_ACTIONS.PRODUCT_DELETED,
        actor,
        ...productTarget(product._id),
        metadata: {
          name: product.name,
          slug: product.slug,
          before: { status: statusBefore },
          skus: product.variants.map((v) => v.sku),
          totalStock: product.totalStock,
        },
        context,
      },
      { session },
    );
  });
}
