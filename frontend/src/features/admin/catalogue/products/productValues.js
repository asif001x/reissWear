import { PRODUCT_TYPES, VARIANT_STATUSES } from '@shop/shared/constants/catalogue';
import { blank, numberOrUndefined } from '../forms.js';
import { moneyInput, parseMoney } from '../money.js';

// Form values ↔ API bodies for products and variants. Field names match the API's, so shared
// schema errors and API `details[].path` land on the right inputs.

/** "Cotton, basics" → ['cotton', 'basics'] (the schema lowercases and checks duplicates). */
export const splitList = (text) =>
  String(text ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

export const productFormValues = (product) => ({
  name: product?.name ?? '',
  slug: product?.slug ?? '',
  type: product?.type ?? PRODUCT_TYPES.SIMPLE,
  categoryId: product?.category?.id ?? '',
  brandId: product?.brand?.id ?? '',
  shortDescription: product?.shortDescription ?? '',
  description: product?.description ?? '',
  tags: (product?.tags ?? []).join(', '),
  isFeatured: Boolean(product?.isFeatured),
});

export const toProductBody = (values) => ({
  name: values.name,
  slug: blank(values.slug),
  type: values.type,
  categoryId: values.categoryId || null,
  brandId: values.brandId || null,
  shortDescription: values.shortDescription ?? '',
  description: values.description ?? '',
  tags: splitList(values.tags).map((tag) => tag.toLowerCase()),
  isFeatured: Boolean(values.isFeatured),
});

export const productBodyOf = (product) => toProductBody(productFormValues(product));

export const PRODUCT_FIELDS = [
  'name',
  'slug',
  'type',
  'categoryId',
  'brandId',
  'shortDescription',
  'description',
  'tags',
];

/** Options editor: values as "S, M, L". */
export const optionsFormValues = (product) => ({
  options: (product?.options ?? []).map((o) => ({ name: o.name, values: o.values.join(', ') })),
});

export const toOptionsBody = (values) => ({
  options: (values.options ?? []).map((o) => ({ name: o.name, values: splitList(o.values) })),
});

export const variantFormValues = (variant, product) => ({
  sku: variant?.sku ?? '',
  optionValues: Object.fromEntries(
    (product?.options ?? []).map((o) => [o.name, variant?.optionValues?.[o.name] ?? '']),
  ),
  price: moneyInput(variant?.price),
  compareAtPrice: moneyInput(variant?.compareAtPrice),
  costPrice: moneyInput(variant?.costPrice),
  lowStockThreshold:
    variant?.lowStockThreshold === null || variant?.lowStockThreshold === undefined
      ? ''
      : String(variant.lowStockThreshold),
  status: variant?.status ?? VARIANT_STATUSES.ACTIVE,
  imageId: variant?.imageId ?? '',
  initialStock: '',
});

/** Form values → variant body (validated with the shared `variantCreateBody`). */
export const toVariantBody = (values, product) => {
  const body = {
    sku: values.sku,
    optionValues:
      product?.type === PRODUCT_TYPES.VARIABLE
        ? Object.fromEntries(
            Object.entries(values.optionValues ?? {}).filter(([, value]) => value !== ''),
          )
        : {},
    price: parseMoney(values.price),
    compareAtPrice: parseMoney(values.compareAtPrice) ?? null,
    costPrice: parseMoney(values.costPrice) ?? null,
    lowStockThreshold: numberOrUndefined(values.lowStockThreshold) ?? null,
    status: values.status,
    imageId: values.imageId || null,
  };
  const initialStock = numberOrUndefined(values.initialStock);
  if (initialStock !== undefined) body.initialStock = initialStock;
  return body;
};

export const variantBodyOf = (variant, product) =>
  toVariantBody(variantFormValues(variant, product), product);

export const VARIANT_FIELDS = [
  'sku',
  'optionValues',
  'price',
  'compareAtPrice',
  'costPrice',
  'lowStockThreshold',
  'status',
  'imageId',
  'initialStock',
];

/** "Size: M · Color: Red", or "Default" for a simple product's variant. */
export const variantLabel = (variant) => {
  const entries = Object.entries(variant.optionValues ?? {});
  return entries.length
    ? entries.map(([name, value]) => `${name}: ${value}`).join(' · ')
    : 'Default';
};
