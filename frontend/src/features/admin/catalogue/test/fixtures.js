import { apiResponse } from '../../../../test/renderRoute.jsx';
import { apiPage, pageMeta } from '../../test/fixtures.js';

// TEST FIXTURES only. Shapes follow the API's toPublicCategory / toPublicBrand / toPublicMedia
// (docs/API_DOCUMENTATION.md §10, Phase 3).

const AT = '2026-11-20T10:00:00.000Z';

export const category = (overrides = {}) => ({
  id: 'd00000000000000000000001',
  name: 'Clothing',
  slug: 'clothing',
  description: '',
  parent: null,
  ancestors: [],
  level: 0,
  image: null,
  status: 'active',
  sortOrder: 0,
  seo: { title: '', description: '' },
  productCount: 0,
  childCount: 0,
  createdBy: null,
  updatedBy: null,
  createdAt: AT,
  updatedAt: AT,
  ...overrides,
});

const CLOTHING = category({ childCount: 2, productCount: 3 });
const TOPS = category({
  id: 'd00000000000000000000002',
  name: 'Tops',
  slug: 'tops',
  parent: { id: CLOTHING.id, name: 'Clothing', slug: 'clothing' },
  ancestors: [{ id: CLOTHING.id, name: 'Clothing', slug: 'clothing' }],
  level: 1,
  productCount: 2,
});
const BOTTOMS = category({
  ...TOPS,
  id: 'd00000000000000000000003',
  name: 'Bottoms',
  slug: 'bottoms',
  sortOrder: 1,
  productCount: 1,
});
const SHOES = category({
  id: 'd00000000000000000000004',
  name: 'Shoes',
  slug: 'shoes',
  sortOrder: 1,
  status: 'inactive',
});

export const CATEGORIES = { clothing: CLOTHING, tops: TOPS, bottoms: BOTTOMS, shoes: SHOES };

/** GET /admin/categories/tree */
export const treeResponse = () =>
  apiResponse({
    tree: [
      {
        ...CLOTHING,
        children: [
          { ...TOPS, children: [] },
          { ...BOTTOMS, children: [] },
        ],
      },
      { ...SHOES, children: [] },
    ],
    total: 4,
  });

export const categoriesPage = (items = Object.values(CATEGORIES), meta) =>
  apiPage(items, meta ?? pageMeta(items.length));

export const brand = (overrides = {}) => ({
  id: 'e00000000000000000000001',
  name: 'Nordic Wool',
  slug: 'nordic-wool',
  description: '',
  website: null,
  logo: null,
  status: 'active',
  sortOrder: 0,
  seo: { title: '', description: '' },
  productCount: 0,
  createdBy: null,
  updatedBy: null,
  createdAt: AT,
  updatedAt: AT,
  ...overrides,
});

export const BRANDS = {
  nordic: brand({ productCount: 2, website: 'https://nordic.example' }),
  acme: brand({ id: 'e00000000000000000000002', name: 'Acme', slug: 'acme', sortOrder: 1 }),
};

export const brandsPage = (items = Object.values(BRANDS), meta) =>
  apiPage(items, meta ?? pageMeta(items.length));

export const media = (overrides = {}) => ({
  id: 'a10000000000000000000001',
  url: 'https://cdn.test.example/public/0123456789abcdef0123456789abcdef.webp',
  mimeType: 'image/webp',
  sizeBytes: 1234,
  width: 640,
  height: 480,
  originalName: 'photo.png',
  createdAt: AT,
  ...overrides,
});

/** A File as a browser gives it to an <input type="file">. */
export const imageFile = (name = 'photo.png', type = 'image/png', size = 2048) =>
  new File([new Uint8Array(size)], name, { type });

export const variant = (overrides = {}) => ({
  id: 'f10000000000000000000001',
  sku: 'TEE-WHITE',
  optionValues: {},
  price: 3800,
  compareAtPrice: null,
  costPrice: null,
  stock: 12,
  lowStockThreshold: null,
  stockStatus: 'in_stock',
  imageId: null,
  status: 'active',
  createdAt: AT,
  updatedAt: AT,
  ...overrides,
});

export const productImage = (overrides = {}) => ({
  id: 'f20000000000000000000001',
  mediaId: 'a10000000000000000000001',
  url: 'https://cdn.test.example/public/0123456789abcdef0123456789abcdef.webp',
  alt: 'White tee',
  width: 800,
  height: 1000,
  ...overrides,
});

const CATEGORY_REF = {
  id: 'd00000000000000000000002',
  name: 'Tops',
  slug: 'tops',
  status: 'active',
  ancestors: [{ id: 'd00000000000000000000001', name: 'Clothing', slug: 'clothing' }],
};

/** The full admin product (GET /admin/products/:id). */
export const product = (overrides = {}) => {
  const base = {
    id: 'f00000000000000000000001',
    name: 'Organic Tee',
    slug: 'organic-tee',
    type: 'simple',
    status: 'draft',
    category: CATEGORY_REF,
    brand: null,
    image: null,
    variantCount: 1,
    skus: ['TEE-WHITE'],
    minPrice: 3800,
    maxPrice: 3800,
    totalStock: 12,
    stock: { low: 0, out: 0 },
    isFeatured: false,
    publishedAt: null,
    shortDescription: '',
    description: '',
    tags: [],
    images: [],
    options: [],
    variants: [variant()],
    seo: { title: '', description: '' },
    publishing: { ready: false, issues: [{ path: 'images', message: 'Add at least one image' }] },
    createdBy: null,
    updatedBy: null,
    createdAt: AT,
    updatedAt: AT,
  };
  return { ...base, ...overrides };
};

/** A variable product with Size × Color options and two variants. */
export const variableProduct = (overrides = {}) =>
  product({
    id: 'f00000000000000000000002',
    name: 'Hoodie',
    slug: 'hoodie',
    type: 'variable',
    options: [
      { name: 'Size', values: ['S', 'M'] },
      { name: 'Color', values: ['Red', 'Blue'] },
    ],
    variants: [
      variant({
        id: 'f10000000000000000000002',
        sku: 'H-S-RED',
        optionValues: { Size: 'S', Color: 'Red' },
        price: 8800,
        stock: 0,
        stockStatus: 'out_of_stock',
      }),
      variant({
        id: 'f10000000000000000000003',
        sku: 'H-M-RED',
        optionValues: { Size: 'M', Color: 'Red' },
        price: 9200,
        stock: 3,
        stockStatus: 'low_stock',
      }),
    ],
    variantCount: 2,
    skus: ['H-S-RED', 'H-M-RED'],
    minPrice: 8800,
    maxPrice: 9200,
    totalStock: 3,
    stock: { low: 1, out: 1 },
    ...overrides,
  });

/** A list row (GET /admin/products): the summary fields only. */
const SUMMARY_KEYS = [
  'id',
  'name',
  'slug',
  'type',
  'status',
  'brand',
  'variantCount',
  'skus',
  'minPrice',
  'maxPrice',
  'totalStock',
  'stock',
  'isFeatured',
  'publishedAt',
  'createdAt',
  'updatedAt',
];
export const productSummary = (p = product()) => ({
  ...Object.fromEntries(SUMMARY_KEYS.map((key) => [key, p[key]])),
  category: p.category && {
    id: p.category.id,
    name: p.category.name,
    slug: p.category.slug,
    status: 'active',
  },
  image: p.images[0] ?? null,
});

/** GET /admin/inventory row. */
export const inventoryRow = (overrides = {}) => ({
  productId: 'f00000000000000000000001',
  productName: 'Organic Tee',
  productSlug: 'organic-tee',
  productStatus: 'active',
  variantId: 'f10000000000000000000001',
  sku: 'TEE-WHITE',
  optionValues: {},
  stock: 3,
  lowStockThreshold: null,
  stockStatus: 'low_stock',
  variantStatus: 'active',
  image: null,
  updatedAt: AT,
  ...overrides,
});

/** GET /admin/inventory/movements row. */
export const movement = (overrides = {}) => ({
  id: 'f30000000000000000000001',
  productId: 'f00000000000000000000001',
  productName: 'Organic Tee',
  variantId: 'f10000000000000000000001',
  sku: 'TEE-WHITE',
  delta: 10,
  stockBefore: 2,
  stockAfter: 12,
  reason: 'restock',
  reference: { type: 'manual', id: null },
  note: 'Delivery 42',
  actor: { id: 'c0000000000000000000000a', name: 'Grace Hopper', email: 'grace@example.com' },
  createdAt: AT,
  ...overrides,
});
