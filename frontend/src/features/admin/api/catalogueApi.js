import { baseApi } from '../../../api/baseApi.js';
import { cleanParams, toPage } from '../../../api/params.js';

const CATEGORY_LIST = { type: 'Category', id: 'LIST' };
const BRAND_LIST = { type: 'Brand', id: 'LIST' };

/**
 * Categories, brands and the media upload (docs/API_DOCUMENTATION.md §10, Phase 3).
 * Every change adds an audit entry, so mutations also invalidate the audit log. Renaming,
 * moving or deleting a category or brand changes what product lists show, so those invalidate
 * products too.
 */
export const catalogueApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    // --- Categories ---------------------------------------------------------------------------
    /** GET /admin/categories?page&limit&q&status&parentId → { items, pagination } */
    listCategories: build.query({
      query: (params) => ({ url: '/admin/categories', params: cleanParams(params) }),
      transformResponse: toPage,
      providesTags: (result) => [
        CATEGORY_LIST,
        ...(result?.items ?? []).map((c) => ({ type: 'Category', id: c.id })),
      ],
    }),
    /** The whole tree: { tree: [node + children], total } */
    getCategoryTree: build.query({
      query: () => ({ url: '/admin/categories/tree' }),
      providesTags: [CATEGORY_LIST],
    }),
    getAdminCategory: build.query({
      query: (categoryId) => ({ url: `/admin/categories/${categoryId}` }),
      transformResponse: (data) => data.category,
      providesTags: (result, error, categoryId) => [{ type: 'Category', id: categoryId }],
    }),
    createCategory: build.mutation({
      query: (body) => ({ url: '/admin/categories', method: 'POST', data: body }),
      transformResponse: (data) => data.category,
      invalidatesTags: (result) => (result ? [CATEGORY_LIST, 'AuditLog'] : []),
    }),
    updateCategory: build.mutation({
      query: ({ categoryId, ...changes }) => ({
        url: `/admin/categories/${categoryId}`,
        method: 'PATCH',
        data: changes,
      }),
      transformResponse: (data) => data.category,
      // A rename or move also changes the ancestors shown for every descendant.
      invalidatesTags: (result) => (result ? ['Category', 'Product', 'AuditLog'] : []),
    }),
    deleteCategory: build.mutation({
      query: (categoryId) => ({ url: `/admin/categories/${categoryId}`, method: 'DELETE' }),
      invalidatesTags: (result, error) => (error ? [] : [CATEGORY_LIST, 'AuditLog']),
    }),
    /** { parentId: id | null, categoryIds: [...] } → siblings in their new order */
    reorderCategories: build.mutation({
      query: (body) => ({ url: '/admin/categories/reorder', method: 'PATCH', data: body }),
      transformResponse: (data) => data.categories,
      invalidatesTags: (result) => (result ? ['Category', 'AuditLog'] : []),
    }),

    // --- Brands -------------------------------------------------------------------------------
    /** GET /admin/brands?page&limit&q&status&sort → { items, pagination } */
    listBrands: build.query({
      query: (params) => ({ url: '/admin/brands', params: cleanParams(params) }),
      transformResponse: toPage,
      providesTags: (result) => [
        BRAND_LIST,
        ...(result?.items ?? []).map((b) => ({ type: 'Brand', id: b.id })),
      ],
    }),
    getAdminBrand: build.query({
      query: (brandId) => ({ url: `/admin/brands/${brandId}` }),
      transformResponse: (data) => data.brand,
      providesTags: (result, error, brandId) => [{ type: 'Brand', id: brandId }],
    }),
    createBrand: build.mutation({
      query: (body) => ({ url: '/admin/brands', method: 'POST', data: body }),
      transformResponse: (data) => data.brand,
      invalidatesTags: (result) => (result ? [BRAND_LIST, 'AuditLog'] : []),
    }),
    updateBrand: build.mutation({
      query: ({ brandId, ...changes }) => ({
        url: `/admin/brands/${brandId}`,
        method: 'PATCH',
        data: changes,
      }),
      transformResponse: (data) => data.brand,
      invalidatesTags: (result, error, { brandId }) =>
        result ? [{ type: 'Brand', id: brandId }, BRAND_LIST, 'Product', 'AuditLog'] : [],
    }),
    deleteBrand: build.mutation({
      query: (brandId) => ({ url: `/admin/brands/${brandId}`, method: 'DELETE' }),
      invalidatesTags: (result, error) => (error ? [] : [BRAND_LIST, 'AuditLog']),
    }),

    // --- Media --------------------------------------------------------------------------------
    /** POST /admin/media (multipart `file`) → media { id, url, width, height, ... } */
    uploadMedia: build.mutation({
      query: (file) => {
        const data = new FormData();
        data.append('file', file);
        return { url: '/admin/media', method: 'POST', data, timeout: 60_000 };
      },
      transformResponse: (data) => data.media,
      invalidatesTags: (result) => (result ? ['AuditLog'] : []),
    }),
  }),
});

export const {
  useListCategoriesQuery,
  useGetCategoryTreeQuery,
  useGetAdminCategoryQuery,
  useCreateCategoryMutation,
  useUpdateCategoryMutation,
  useDeleteCategoryMutation,
  useReorderCategoriesMutation,
  useListBrandsQuery,
  useGetAdminBrandQuery,
  useCreateBrandMutation,
  useUpdateBrandMutation,
  useDeleteBrandMutation,
  useUploadMediaMutation,
} = catalogueApi;
