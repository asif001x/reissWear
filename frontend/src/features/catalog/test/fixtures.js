import { apiResponse } from '../../../test/renderRoute.jsx';

// TEST FIXTURES only. Shapes follow the public DTOs (backend storefront.dto.js,
// docs/API_DOCUMENTATION.md §5): slugs and SKUs, never database ids.

const img = (name, alt = '') => ({
  url: `https://cdn.test.example/public/${name}.webp`,
  alt,
  width: 800,
  height: 1000,
});

export const category = (name, slug, extra = {}) => ({
  name,
  slug,
  description: `${name} description`,
  image: { url: `https://cdn.test.example/public/cat-${slug}.webp`, width: 600, height: 750 },
  level: 0,
  ancestors: [],
  productCount: 2,
  seo: { title: name, description: '' },
  ...extra,
});

const TOPS = category('Tops', 'tops', {
  level: 1,
  ancestors: [{ name: 'Clothing', slug: 'clothing' }],
});
export const CLOTHING = category('Clothing', 'clothing', { children: [{ ...TOPS, children: [] }] });
export const HOME = category('Home', 'home', { children: [], image: null });
export const TREE = [CLOTHING, HOME];

export const treeResponse = () => apiResponse({ tree: TREE, total: 3 });

export const brand = (name, slug, extra = {}) => ({
  name,
  slug,
  description: `${name} description`,
  website: null,
  logo: null,
  productCount: 1,
  seo: { title: name, description: '' },
  ...extra,
});
export const BRANDS = [brand('Acme', 'acme'), brand('Nordic Wool', 'nordic-wool')];

/** A list response as the API sends it: `data` + pagination `meta`. */
export const listResponse = (items, { page = 1, limit = 12, total = items.length } = {}) => ({
  status: 200,
  headers: {},
  data: {
    success: true,
    data: items,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      hasNextPage: page * limit < total,
    },
  },
});

export const brandsResponse = () => listResponse(BRANDS, { limit: 100 });

export const summary = (name, slug, extra = {}) => ({
  name,
  slug,
  type: 'simple',
  shortDescription: `${name} in short`,
  category: { name: 'Tops', slug: 'tops' },
  brand: null,
  image: img(`${slug}-1`, `${name} front`),
  hoverImage: img(`${slug}-2`),
  price: 3800,
  maxPrice: 3800,
  compareAtPrice: null,
  inStock: true,
  variantCount: 1,
  quickAdd: { sku: `${slug.toUpperCase()}-1`, maxQuantity: 10 },
  isFeatured: false,
  publishedAt: '2026-11-20T10:00:00.000Z',
  ...extra,
});

export const TEE = summary('Organic Tee', 'organic-tee', { brand: { name: 'Acme', slug: 'acme' } });
export const HOODIE = summary('Heavyweight Hoodie', 'hoodie', {
  type: 'variable',
  price: 8800,
  maxPrice: 9200,
  variantCount: 3,
  quickAdd: null,
});
export const SOLD_OUT = summary('Wool Coat', 'wool-coat', {
  inStock: false,
  quickAdd: null,
  price: 30000,
  maxPrice: 30000,
});

const variant = (sku, optionValues, extra = {}) => ({
  sku,
  optionValues,
  price: 8800,
  compareAtPrice: null,
  availability: 'in_stock',
  stockLeft: null,
  maxQuantity: 10,
  image: null,
  ...extra,
});

/** Product page of a simple product. */
export const teeDetail = (extra = {}) => ({
  ...TEE,
  description: 'Knitted from organic cotton.\nPre-shrunk.',
  tags: ['cotton'],
  category: { name: 'Tops', slug: 'tops', ancestors: [{ name: 'Clothing', slug: 'clothing' }] },
  images: [img('organic-tee-1', 'Organic Tee front'), img('organic-tee-2', 'Organic Tee back')],
  options: [],
  variants: [variant('ORGANIC-TEE-1', {}, { price: 3800, compareAtPrice: 4500 })],
  seo: { title: 'Organic Tee', description: 'A tee' },
  ...extra,
});

/**
 * Product page of a variable product: Size S/M/L × Color Red/Blue, but only four real
 * combinations: S-Red, M-Red (sold out), M-Blue (low stock, own image), L-Blue.
 */
export const hoodieDetail = (extra = {}) => ({
  ...HOODIE,
  description: 'Loopback fleece.',
  tags: [],
  category: { name: 'Tops', slug: 'tops', ancestors: [{ name: 'Clothing', slug: 'clothing' }] },
  images: [
    img('hoodie-1', 'Hoodie front'),
    img('hoodie-2', 'Hoodie back'),
    img('hoodie-blue', 'Blue hoodie'),
  ],
  options: [
    { name: 'Size', values: ['S', 'M', 'L'] },
    { name: 'Color', values: ['Red', 'Blue'] },
  ],
  variants: [
    variant('H-S-RED', { Size: 'S', Color: 'Red' }),
    variant(
      'H-M-RED',
      { Size: 'M', Color: 'Red' },
      { availability: 'out_of_stock', maxQuantity: 0 },
    ),
    variant(
      'H-M-BLUE',
      { Size: 'M', Color: 'Blue' },
      {
        price: 9200,
        availability: 'low_stock',
        stockLeft: 2,
        maxQuantity: 2,
        image: img('hoodie-blue', 'Blue hoodie'),
      },
    ),
    variant('H-L-BLUE', { Size: 'L', Color: 'Blue' }, { price: 9000 }),
  ],
  seo: { title: 'Heavyweight Hoodie', description: '' },
  ...extra,
});

/** Handlers every storefront page needs (layout navigation and filters). */
export const storefrontHandlers = (extra = {}) => ({
  'GET /categories/tree': treeResponse,
  'GET /brands': brandsResponse,
  'GET /products': () => listResponse([TEE, HOODIE, SOLD_OUT]),
  ...extra,
});

/** A priced cart line as the API returns it (server cart or guest bag). */
export const cartLine = (extra = {}) => ({
  slug: 'organic-tee',
  sku: 'ORGANIC-TEE-1',
  name: 'Organic Tee',
  image: {
    url: 'https://cdn.test.example/public/organic-tee-1.webp',
    alt: '',
    width: null,
    height: null,
  },
  optionValues: {},
  variantLabel: '',
  quantity: 1,
  unitPrice: 3800,
  compareAtPrice: null,
  lineTotal: 3800,
  available: true,
  availability: 'in_stock',
  stockLeft: null,
  maxQuantity: 10,
  issues: [],
  ...extra,
});

/** A cart response: totals are what the API would send for these lines. */
export function cartBody(items, extra = {}) {
  const issues = items.flatMap((i) => i.issues);
  const blocking = issues.some((i) => i.code !== 'price_changed');
  const priceChanged = issues.some((i) => i.code === 'price_changed');
  return {
    items,
    itemCount: items.reduce((s, i) => s + i.quantity, 0),
    lineCount: items.length,
    subtotal: items.reduce((s, i) => s + i.lineTotal, 0),
    currency: 'BDT',
    hasBlockingIssues: blocking,
    hasPriceChanges: priceChanged,
    checkoutReady: items.length > 0 && !blocking && !priceChanged,
    updatedAt: null,
    ...extra,
  };
}

export const cartResponse = (items, extra) => apiResponse({ cart: cartBody(items, extra) });

const GUEST_PRICES = {
  'ORGANIC-TEE-1': ['Organic Tee', 3800],
  'H-S-RED': ['Heavyweight Hoodie', 8800],
};

/** POST /cart/price as the API answers it for the fixture products (unknown SKUs: unavailable). */
export const guestPriceHandler = ({ data }, { unavailable = [] } = {}) =>
  cartResponse(
    data.items.map(({ slug, sku, quantity }) => {
      const known = unavailable.includes(sku) ? null : GUEST_PRICES[sku];
      if (!known) {
        return cartLine({
          slug,
          sku,
          name: null,
          image: null,
          quantity,
          unitPrice: null,
          lineTotal: 0,
          available: false,
          availability: 'out_of_stock',
          maxQuantity: 0,
          issues: [{ code: 'unavailable', message: 'This item is no longer available.' }],
        });
      }
      return cartLine({
        slug,
        sku,
        name: known[0],
        quantity,
        unitPrice: known[1],
        lineTotal: known[1] * quantity,
      });
    }),
  );
