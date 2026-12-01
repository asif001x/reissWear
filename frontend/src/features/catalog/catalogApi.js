import { baseApi } from '../../api/baseApi.js';
import { cleanParams, toPage } from '../../api/params.js';

/**
 * Public catalogue (Phase 4, docs/API_DOCUMENTATION.md §5). Read-only, no session needed; the
 * API returns only what customers may see. Products, categories and brands are identified by
 * slug, variants by SKU. Endpoint names are shared with the admin APIs injected into
 * `baseApi`, so storefront names never reuse an admin one (e.g. the admin `getCategoryTree`).
 */
export const catalogApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    /** GET /categories/tree → { tree: [category + children], total } */
    getCategories: build.query({
      query: () => ({ url: '/categories/tree' }),
    }),
    /** GET /categories/:slug → category (with ancestors and children) */
    getCategory: build.query({
      query: (slug) => ({ url: `/categories/${slug}` }),
      transformResponse: (data) => data.category,
    }),
    /** GET /brands?page&limit → { items, pagination } */
    getBrands: build.query({
      query: (params = {}) => ({ url: '/brands', params: cleanParams(params) }),
      transformResponse: toPage,
    }),
    getBrand: build.query({
      query: (slug) => ({ url: `/brands/${slug}` }),
      transformResponse: (data) => data.brand,
    }),
    /** GET /products?q&category&brand&minPrice&maxPrice&inStock&featured&sort&page&limit */
    getProducts: build.query({
      query: (params = {}) => ({ url: '/products', params: cleanParams(params) }),
      transformResponse: toPage,
    }),
    /** GET /products/:slug → product (404 unless it is publicly visible) */
    getProduct: build.query({
      query: (slug) => ({ url: `/products/${slug}` }),
      transformResponse: (data) => data.product,
    }),
    getRelatedProducts: build.query({
      query: (slug) => ({ url: `/products/${slug}/related` }),
      transformResponse: (data) => data.products,
    }),
  }),
});

export const {
  useGetCategoriesQuery,
  useGetCategoryQuery,
  useGetBrandsQuery,
  useGetBrandQuery,
  useGetProductsQuery,
  useGetProductQuery,
  useGetRelatedProductsQuery,
} = catalogApi;

/** Tree → flat list (parents before children), each with its level. */
export function flattenCategories(nodes = [], out = []) {
  for (const node of nodes) {
    out.push(node);
    flattenCategories(node.children, out);
  }
  return out;
}
