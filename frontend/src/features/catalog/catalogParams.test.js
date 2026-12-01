import { describe, expect, it } from 'vitest';
import {
  LISTING_PAGE_SIZE,
  PRICE_RANGES,
  parseListingParams,
  updateSearch,
} from './catalogParams.js';

describe('parseListingParams', () => {
  it('reads valid listing params from the URL', () => {
    const params = parseListingParams(
      new URLSearchParams(
        'q=+linen+&brand=acme&minPrice=5000&maxPrice=15000&inStock=true&sort=price&page=2',
      ),
      { category: 'clothing' },
    );
    expect(params).toEqual({
      q: 'linen',
      category: 'clothing',
      brand: 'acme',
      minPrice: 5000,
      maxPrice: 15000,
      inStock: true,
      sort: 'price',
      page: 2,
      limit: LISTING_PAGE_SIZE,
    });
  });

  it('drops invalid or hostile values instead of sending them', () => {
    const params = parseListingParams(
      new URLSearchParams(
        'minPrice=-5&maxPrice=abc&inStock=yes&sort=$where&page=0&brand=Not A Slug&category=x[$ne]',
      ),
    );
    expect(params).toMatchObject({
      minPrice: undefined,
      maxPrice: undefined,
      inStock: undefined,
      brand: undefined,
      category: undefined,
      sort: 'featured',
      page: 1,
    });
    expect(parseListingParams(new URLSearchParams(`q=${'x'.repeat(300)}`)).q).toHaveLength(100);
    // An impossible range and a sort the API does not offer are dropped.
    expect(
      parseListingParams(new URLSearchParams('minPrice=900&maxPrice=100&sort=-popularity')),
    ).toMatchObject({ minPrice: undefined, maxPrice: undefined, sort: 'featured' });
    // Relevance needs a search query.
    expect(parseListingParams(new URLSearchParams('sort=relevance')).sort).toBe('featured');
    expect(parseListingParams(new URLSearchParams('q=mug&sort=relevance')).sort).toBe('relevance');
    expect(parseListingParams(new URLSearchParams('sort=best-selling')).sort).toBe('best-selling');
  });
});

describe('updateSearch', () => {
  it('sets and removes keys, and resets the page when a filter changes', () => {
    const current = new URLSearchParams('q=mug&page=3&inStock=true');
    expect(updateSearch(current, { sort: 'price', inStock: undefined })).toBe('?q=mug&sort=price');
    expect(updateSearch(current, { page: 4 })).toBe('?q=mug&page=4&inStock=true');
    expect(updateSearch(new URLSearchParams('page=2'), {})).toBe('');
  });
});

describe('price ranges (BDT)', () => {
  it('are labelled in taka', () => {
    expect(PRICE_RANGES.map((r) => r.label)).toEqual([
      'Under ৳1,000',
      '৳1,000 to ৳3,000',
      '৳3,000 to ৳6,000',
      '৳6,000 and above',
    ]);
  });
});
