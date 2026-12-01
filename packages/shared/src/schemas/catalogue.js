import { z } from 'zod';
import {
  CATALOGUE_LIMITS as LIMITS,
  CATALOGUE_STATUSES,
  INVENTORY_REASONS,
  MANUAL_ADJUSTMENT_REASONS,
  PRODUCT_STATUSES,
  PRODUCT_TYPES,
  VARIANT_STATUSES,
} from '../constants/catalogue.js';
import { money, objectId, paginationQuery, searchText } from './common.js';

// Catalogue request contracts (Phase 3, docs/API_DOCUMENTATION.md §10). Every body is strict:
// unknown fields are rejected, so a client cannot set server-owned values (stock, slug paths,
// createdBy, denormalised prices...).

// ---------------------------------------------------------------------------------------------
// Shared building blocks

/** "Café Crème 2" → "cafe-creme-2". Used when a slug is not given. */
export const toSlug = (text) =>
  text
    .trim()
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120)
    .replace(/-+$/, '');

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const slug = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Slug must be at least 2 characters')
  .max(120, 'Slug must be at most 120 characters')
  .regex(SLUG_PATTERN, 'Use lowercase letters, numbers and single hyphens (e.g. summer-shoes)');

const text = (max, label) =>
  z.string().trim().max(max, `${label} must be at most ${max} characters`);

const nameOf = (label, max) =>
  z
    .string()
    .trim()
    .min(2, `${label} must be at least 2 characters`)
    .max(max, `${label} must be at most ${max} characters`);

export const seo = z.strictObject({
  title: text(70, 'SEO title').optional(),
  description: text(160, 'SEO description').optional(),
});

const sortOrder = z.number().int().min(0).max(1_000_000);
const catalogueStatus = z.enum(Object.values(CATALOGUE_STATUSES));

/** A name that cannot produce a slug ("!!") needs an explicit one. */
const requireSlugSource = (body, ctx) => {
  if (!body.slug && body.name && toSlug(body.name).length < 2) {
    ctx.addIssue({
      code: 'custom',
      path: ['slug'],
      message: 'Enter a slug: the name has too few letters or digits to make one',
    });
  }
};

const atLeastOne = (body) => Object.keys(body).length > 0;
const NOTHING = { message: 'Provide at least one field to change' };

/** `''` clears an optional URL. */
const websiteUrl = z
  .string()
  .trim()
  .max(300, 'Website must be at most 300 characters')
  .transform((value) => value || null)
  .pipe(
    z
      .url({ protocol: /^https?$/, error: 'Enter a full web address starting with https://' })
      .nullable(),
  );

const uniqueBy = (key) => (list) => new Set(list.map(key)).size === list.length;

// ---------------------------------------------------------------------------------------------
// Categories

export const categoryIdParams = z.strictObject({ categoryId: objectId });

export const categoryListQuery = paginationQuery.extend({
  q: searchText.optional(),
  status: catalogueStatus.optional(),
  // `root` = top-level categories only.
  parentId: z.union([objectId, z.literal('root')]).optional(),
});

const categoryFields = {
  name: nameOf('Name', 80),
  slug: slug.optional(),
  description: text(2000, 'Description').optional(),
  parentId: objectId.nullable().optional(),
  imageId: objectId.nullable().optional(),
  status: catalogueStatus.optional(),
  sortOrder: sortOrder.optional(),
  seo: seo.optional(),
};

export const categoryCreateBody = z.strictObject(categoryFields).superRefine(requireSlugSource);

export const categoryUpdateBody = z
  .strictObject({ ...categoryFields, name: categoryFields.name.optional() })
  .refine(atLeastOne, NOTHING);

/** Sets the order of every child of one parent (`null` = top level), first to last. */
export const categoryReorderBody = z.strictObject({
  parentId: objectId.nullable(),
  categoryIds: z
    .array(objectId)
    .min(1)
    .max(500)
    .refine(
      uniqueBy((id) => id.toLowerCase()),
      'Each category may appear only once',
    ),
});

// ---------------------------------------------------------------------------------------------
// Brands

export const brandIdParams = z.strictObject({ brandId: objectId });

export const BRAND_SORTS = Object.freeze(['sortOrder', 'name', '-createdAt']);

export const brandListQuery = paginationQuery.extend({
  q: searchText.optional(),
  status: catalogueStatus.optional(),
  sort: z.enum(BRAND_SORTS).default('sortOrder'),
});

const brandFields = {
  name: nameOf('Name', 80),
  slug: slug.optional(),
  description: text(2000, 'Description').optional(),
  website: websiteUrl.optional(),
  logoId: objectId.nullable().optional(),
  status: catalogueStatus.optional(),
  sortOrder: sortOrder.optional(),
  seo: seo.optional(),
};

export const brandCreateBody = z.strictObject(brandFields).superRefine(requireSlugSource);

export const brandUpdateBody = z
  .strictObject({ ...brandFields, name: brandFields.name.optional() })
  .refine(atLeastOne, NOTHING);

// ---------------------------------------------------------------------------------------------
// Products

export const productIdParams = z.strictObject({ productId: objectId });

/** Option names become object keys, so they never contain "." or start with "$". */
export const optionName = z
  .string()
  .trim()
  .min(1, 'Enter an option name')
  .max(30, 'Option names are at most 30 characters')
  .regex(/^[\p{L}\p{N}][\p{L}\p{N} &'/-]*$/u, "Use letters, numbers, spaces, &, ', / and -");

export const optionValue = z
  .string()
  .trim()
  .min(1, 'Enter a value')
  .max(50, 'Option values are at most 50 characters');

const lower = (value) => value.toLowerCase();

export const productOptions = z
  .array(
    z.strictObject({
      name: optionName,
      values: z
        .array(optionValue)
        .min(1, 'Add at least one value')
        .max(LIMITS.OPTION_MAX_VALUES)
        .refine(uniqueBy(lower), 'Each value may appear only once'),
    }),
  )
  .max(LIMITS.PRODUCT_MAX_OPTIONS, `At most ${LIMITS.PRODUCT_MAX_OPTIONS} options`)
  .refine(
    uniqueBy((option) => option.name.toLowerCase()),
    'Each option name may appear only once',
  );

export const tag = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(40, 'Tags are at most 40 characters')
  .regex(/^[\p{L}\p{N}][\p{L}\p{N} &'-]*$/u, 'Use letters, numbers, spaces, & and -');

const tags = z
  .array(tag)
  .max(LIMITS.PRODUCT_MAX_TAGS, `At most ${LIMITS.PRODUCT_MAX_TAGS} tags`)
  .refine(uniqueBy(lower), 'Each tag may appear only once');

export const PRODUCT_SORTS = Object.freeze([
  '-updatedAt',
  '-createdAt',
  'name',
  '-name',
  'minPrice',
  '-minPrice',
]);
export const STOCK_FILTERS = Object.freeze(['in', 'low', 'out']);

export const productListQuery = paginationQuery.extend({
  // Name contains (case-insensitive) or exact SKU.
  q: searchText.optional(),
  status: z.enum(Object.values(PRODUCT_STATUSES)).optional(),
  // Matches the category and everything below it.
  categoryId: objectId.optional(),
  brandId: objectId.optional(),
  type: z.enum(Object.values(PRODUCT_TYPES)).optional(),
  stock: z.enum(STOCK_FILTERS).optional(),
  sort: z.enum(PRODUCT_SORTS).default('-updatedAt'),
});

const productFields = {
  name: nameOf('Name', 200),
  slug: slug.optional(),
  type: z.enum(Object.values(PRODUCT_TYPES)).optional(),
  shortDescription: text(500, 'Short description').optional(),
  // Plain text: rendered as text, never as HTML (docs/SECURITY.md §4).
  description: text(10_000, 'Description').optional(),
  categoryId: objectId.nullable().optional(),
  brandId: objectId.nullable().optional(),
  tags: tags.optional(),
  options: productOptions.optional(),
  isFeatured: z.boolean().optional(),
  seo: seo.optional(),
};

const optionsNeedVariableType = (body, ctx) => {
  if (body.type === PRODUCT_TYPES.SIMPLE && body.options?.length) {
    ctx.addIssue({
      code: 'custom',
      path: ['options'],
      message: 'Simple products have no options. Choose "Variable" to add options.',
    });
  }
};

/** New products always start as drafts. */
export const productCreateBody = z
  .strictObject(productFields)
  .superRefine(requireSlugSource)
  .superRefine(optionsNeedVariableType);

export const productUpdateBody = z
  .strictObject({
    ...productFields,
    name: productFields.name.optional(),
    status: z.enum(Object.values(PRODUCT_STATUSES)).optional(),
  })
  .refine(atLeastOne, NOTHING)
  .superRefine(optionsNeedVariableType);

// ---------------------------------------------------------------------------------------------
// Variants (embedded in products, ADR-005)

export const variantParams = z.strictObject({ productId: objectId, variantId: objectId });

export const sku = z
  .string()
  .trim()
  .toUpperCase()
  .min(1, 'Enter a SKU')
  .max(64, 'SKUs are at most 64 characters')
  .regex(/^[A-Z0-9][A-Z0-9._-]*$/, 'Use letters, numbers, ".", "_" and "-" (e.g. TEE-RED-M)');

const stockQuantity = z.number().int().min(0).max(LIMITS.MAX_STOCK);

const compareAbovePrice = (body, ctx) => {
  if (
    body.compareAtPrice !== undefined &&
    body.compareAtPrice !== null &&
    body.price !== undefined &&
    body.compareAtPrice <= body.price
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['compareAtPrice'],
      message: 'The compare-at price must be higher than the price',
    });
  }
};

const variantFields = {
  sku,
  // { "Size": "M", "Color": "Red" }: one value per product option. `{}` for simple products.
  optionValues: z.record(optionName, optionValue),
  price: money,
  compareAtPrice: money.nullable().optional(),
  costPrice: money.nullable().optional(),
  lowStockThreshold: stockQuantity.nullable().optional(),
  status: z.enum(Object.values(VARIANT_STATUSES)).optional(),
  // One of the product's gallery images.
  imageId: objectId.nullable().optional(),
};

/**
 * Stock is never set here: `initialStock` is recorded as an inventory movement (and needs
 * `inventory:update`); later changes go through POST /admin/inventory/adjust.
 */
export const variantCreateBody = z
  .strictObject({
    ...variantFields,
    optionValues: variantFields.optionValues.default({}),
    initialStock: stockQuantity.optional(),
  })
  .superRefine(compareAbovePrice);

export const variantUpdateBody = z
  .strictObject({
    sku: variantFields.sku.optional(),
    optionValues: variantFields.optionValues.optional(),
    price: variantFields.price.optional(),
    compareAtPrice: variantFields.compareAtPrice,
    costPrice: variantFields.costPrice,
    lowStockThreshold: variantFields.lowStockThreshold,
    status: variantFields.status,
    imageId: variantFields.imageId,
  })
  .refine(atLeastOne, NOTHING)
  .superRefine(compareAbovePrice);

// ---------------------------------------------------------------------------------------------
// Product images

export const productImageParams = z.strictObject({ productId: objectId, imageId: objectId });

export const imageAlt = text(200, 'Alt text');

/** Text fields sent with a multipart upload. */
export const imageUploadFields = z.strictObject({ alt: imageAlt.optional() });

export const productImageUpdateBody = z.strictObject({ alt: imageAlt });

/** Every image of the product, in the new order. The first one is the primary image. */
export const productImageOrderBody = z.strictObject({
  imageIds: z
    .array(objectId)
    .min(1)
    .max(LIMITS.PRODUCT_MAX_IMAGES)
    .refine(
      uniqueBy((id) => id.toLowerCase()),
      'Each image may appear only once',
    ),
});

// ---------------------------------------------------------------------------------------------
// Inventory

/** `Idempotency-Key` header on stock adjustments: a retry with the same key is not applied twice. */
export const idempotencyKey = z.uuid('Idempotency-Key must be a UUID');

export const inventoryListQuery = paginationQuery.extend({
  // Product name contains, or exact SKU.
  q: searchText.optional(),
  stock: z.enum(STOCK_FILTERS).optional(),
  categoryId: objectId.optional(),
  brandId: objectId.optional(),
  productId: objectId.optional(),
});

/**
 * Exactly one of `delta` (add or remove units) or `setTo` (the counted quantity). Restock and
 * return only add stock, damaged and lost only remove it, correction does either.
 */
export const inventoryAdjustBody = z
  .strictObject({
    productId: objectId,
    variantId: objectId,
    delta: z
      .number()
      .int('Enter a whole number')
      .min(-LIMITS.MAX_STOCK)
      .max(LIMITS.MAX_STOCK)
      .refine((value) => value !== 0, 'The change cannot be zero')
      .optional(),
    setTo: stockQuantity.optional(),
    reason: z.enum(Object.keys(MANUAL_ADJUSTMENT_REASONS), { error: 'Choose a reason' }),
    note: text(300, 'Note').optional(),
  })
  .superRefine((body, ctx) => {
    if ((body.delta === undefined) === (body.setTo === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['delta'],
        message: 'Give either a change (delta) or a new quantity (setTo)',
      });
      return;
    }
    const direction = MANUAL_ADJUSTMENT_REASONS[body.reason];
    if (body.delta !== undefined && direction === 'in' && body.delta < 0) {
      ctx.addIssue({ code: 'custom', path: ['delta'], message: 'This reason only adds stock' });
    }
    if (body.delta !== undefined && direction === 'out' && body.delta > 0) {
      ctx.addIssue({ code: 'custom', path: ['delta'], message: 'This reason only removes stock' });
    }
  });

export const movementListQuery = paginationQuery
  .extend({
    productId: objectId.optional(),
    variantId: objectId.optional(),
    reason: z.enum(Object.values(INVENTORY_REASONS)).optional(),
  })
  .refine((q) => !q.variantId || q.productId, {
    message: 'variantId needs productId',
    path: ['variantId'],
  });
