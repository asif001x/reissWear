import { PAGINATION } from '@shop/shared/constants/pagination';
import { SLUG_PATTERN } from '@shop/shared/schemas/catalogue';
import { formatMoney } from '../../lib/formatMoney.js';

/**
 * Listing parameters live in the URL (CONVENTIONS.md §4) and use the public GET /products
 * contract (docs/API_DOCUMENTATION.md §5): q, category, brand (slugs), minPrice, maxPrice
 * (minor units), inStock, onSale, sort, page, limit. Invalid values are dropped, never sent: the API
 * would refuse them.
 */

export const LISTING_PAGE_SIZE = 12;

// `best-selling`: most units sold in orders that are not cancelled (products.soldCount).
export const SORT_OPTIONS = [
  { value: 'featured', label: 'Featured' },
  { value: 'newest', label: 'Newest' },
  { value: 'best-selling', label: 'Best selling' },
  { value: 'price', label: 'Price: low to high' },
  { value: '-price', label: 'Price: high to low' },
  { value: 'name', label: 'Name: A to Z' },
];
export const RELEVANCE_SORT = { value: 'relevance', label: 'Most relevant' };
const SORT_VALUES = new Set([...SORT_OPTIONS, RELEVANCE_SORT].map((o) => o.value));

// BDT minor units: ৳1,000 = 100000.
export const PRICE_RANGES = [
  { id: 'under-1000', max: 100000 },
  { id: '1000-3000', min: 100000, max: 300000 },
  { id: '3000-6000', min: 300000, max: 600000 },
  { id: '6000-plus', min: 600000 },
].map((range) => ({
  ...range,
  label:
    range.min === undefined
      ? `Under ${formatMoney(range.max)}`
      : range.max === undefined
        ? `${formatMoney(range.min)} and above`
        : `${formatMoney(range.min)} to ${formatMoney(range.max)}`,
}));

const MAX_PRICE = 100_000_000;

const toInt = (value, { min = 0, max = MAX_PRICE } = {}) => {
  if (value === null || value === '' || !/^\d+$/.test(value)) return undefined;
  const n = Number(value);
  return n >= min && n <= max ? n : undefined;
};

const toSlug = (value) => (value && SLUG_PATTERN.test(value) ? value : undefined);

/**
 * Reads listing params from URLSearchParams.
 * @param {URLSearchParams} searchParams
 * @param {{ category?: string, brand?: string, defaultSort?: string }} [overrides] route params
 */
export function parseListingParams(
  searchParams,
  { category, brand, defaultSort = 'featured' } = {},
) {
  const q = (searchParams.get('q') ?? '').trim().slice(0, 100);
  const sort = searchParams.get('sort');
  let minPrice = toInt(searchParams.get('minPrice'));
  let maxPrice = toInt(searchParams.get('maxPrice'));
  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
    minPrice = undefined;
    maxPrice = undefined;
  }
  return {
    q: q || undefined,
    category: toSlug(category ?? searchParams.get('category')),
    brand: toSlug(brand ?? searchParams.get('brand')),
    minPrice,
    maxPrice,
    inStock: searchParams.get('inStock') === 'true' || undefined,
    onSale: searchParams.get('onSale') === 'true' || undefined,
    sort: SORT_VALUES.has(sort) && (sort !== RELEVANCE_SORT.value || q) ? sort : defaultSort,
    page: toInt(searchParams.get('page'), { min: 1, max: 10_000 }) ?? PAGINATION.DEFAULT_PAGE,
    limit: LISTING_PAGE_SIZE,
  };
}

/** Returns a new query string with `changes` applied. Changing any filter resets the page. */
export function updateSearch(searchParams, changes) {
  const next = new URLSearchParams(searchParams);
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined || value === null || value === '' || value === false) next.delete(key);
    else next.set(key, String(value));
  }
  if (!('page' in changes)) next.delete('page');
  const qs = next.toString();
  return qs ? `?${qs}` : '';
}
