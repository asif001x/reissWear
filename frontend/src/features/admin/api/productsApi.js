import { baseApi } from '../../../api/baseApi.js';
import { cleanParams, toPage } from '../../../api/params.js';

const LIST = { type: 'Product', id: 'LIST' };

/**
 * Products, variants and product images (docs/API_DOCUMENTATION.md §10, Phase 3). Names are
 * prefixed `Admin` where the storefront's catalogApi already uses the plain name: endpoint
 * names are shared by every API injected into `baseApi`.
 *
 * Every product mutation answers with the full product, which is written straight into the
 * cached `getAdminProduct` entry (no refetch); lists, counts, inventory and the audit log are
 * invalidated because the change affects them too.
 */
const storeProduct =
  (pick) =>
  async (arg, { dispatch, queryFulfilled }) => {
    try {
      const { data } = await queryFulfilled;
      const product = pick(data);
      dispatch(productsApi.util.upsertQueryData('getAdminProduct', product.id, product));
    } catch {
      // The page shows the mutation's own error.
    }
  };

const AFFECTED = [LIST, 'Category', 'Brand', 'Inventory', 'AuditLog'];

export const productsApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    /** GET /admin/products?page&limit&q&status&categoryId&brandId&type&stock&sort */
    listAdminProducts: build.query({
      query: (params) => ({ url: '/admin/products', params: cleanParams(params) }),
      transformResponse: toPage,
      providesTags: (result) => [
        LIST,
        ...(result?.items ?? []).map((p) => ({ type: 'Product', id: p.id })),
      ],
    }),
    getAdminProduct: build.query({
      query: (productId) => ({ url: `/admin/products/${productId}` }),
      transformResponse: (data) => data.product,
      providesTags: (result, error, productId) => [{ type: 'Product', id: productId }],
    }),
    createProduct: build.mutation({
      query: (body) => ({ url: '/admin/products', method: 'POST', data: body }),
      transformResponse: (data) => data.product,
      onQueryStarted: storeProduct((product) => product),
      invalidatesTags: (result) => (result ? AFFECTED : []),
    }),
    updateProduct: build.mutation({
      query: ({ productId, ...changes }) => ({
        url: `/admin/products/${productId}`,
        method: 'PATCH',
        data: changes,
      }),
      transformResponse: (data) => data.product,
      onQueryStarted: storeProduct((product) => product),
      invalidatesTags: (result) => (result ? AFFECTED : []),
    }),
    deleteProduct: build.mutation({
      query: (productId) => ({ url: `/admin/products/${productId}`, method: 'DELETE' }),
      invalidatesTags: (result, error) => (error ? [] : AFFECTED),
    }),

    // --- Variants: answer { product, variant } -------------------------------------------------
    addVariant: build.mutation({
      query: ({ productId, ...body }) => ({
        url: `/admin/products/${productId}/variants`,
        method: 'POST',
        data: body,
      }),
      onQueryStarted: storeProduct((data) => data.product),
      invalidatesTags: (result) => (result ? AFFECTED : []),
    }),
    updateVariant: build.mutation({
      query: ({ productId, variantId, ...changes }) => ({
        url: `/admin/products/${productId}/variants/${variantId}`,
        method: 'PATCH',
        data: changes,
      }),
      onQueryStarted: storeProduct((data) => data.product),
      invalidatesTags: (result) => (result ? AFFECTED : []),
    }),
    removeVariant: build.mutation({
      query: ({ productId, variantId }) => ({
        url: `/admin/products/${productId}/variants/${variantId}`,
        method: 'DELETE',
      }),
      onQueryStarted: storeProduct((data) => data.product),
      invalidatesTags: (result) => (result ? AFFECTED : []),
    }),

    // --- Images: answer { product } (upload also { image }) ------------------------------------
    /** POST /admin/products/:id/images (multipart `file`, optional `alt`) */
    uploadProductImage: build.mutation({
      query: ({ productId, file, alt }) => {
        const data = new FormData();
        data.append('file', file);
        if (alt) data.append('alt', alt);
        return {
          url: `/admin/products/${productId}/images`,
          method: 'POST',
          data,
          timeout: 60_000,
        };
      },
      onQueryStarted: storeProduct((data) => data.product),
      invalidatesTags: (result) => (result ? [LIST, 'Inventory', 'AuditLog'] : []),
    }),
    updateProductImage: build.mutation({
      query: ({ productId, imageId, alt }) => ({
        url: `/admin/products/${productId}/images/${imageId}`,
        method: 'PATCH',
        data: { alt },
      }),
      onQueryStarted: storeProduct((data) => data.product),
      invalidatesTags: (result) => (result ? ['AuditLog'] : []),
    }),
    /** Every image id in the new order; the first becomes the primary image. */
    reorderProductImages: build.mutation({
      query: ({ productId, imageIds }) => ({
        url: `/admin/products/${productId}/images/order`,
        method: 'PATCH',
        data: { imageIds },
      }),
      onQueryStarted: storeProduct((data) => data.product),
      invalidatesTags: (result) => (result ? [LIST, 'Inventory', 'AuditLog'] : []),
    }),
    removeProductImage: build.mutation({
      query: ({ productId, imageId }) => ({
        url: `/admin/products/${productId}/images/${imageId}`,
        method: 'DELETE',
      }),
      onQueryStarted: storeProduct((data) => data.product),
      invalidatesTags: (result) => (result ? [LIST, 'Inventory', 'AuditLog'] : []),
    }),
  }),
});

export const {
  useListAdminProductsQuery,
  useGetAdminProductQuery,
  useCreateProductMutation,
  useUpdateProductMutation,
  useDeleteProductMutation,
  useAddVariantMutation,
  useUpdateVariantMutation,
  useRemoveVariantMutation,
  useUploadProductImageMutation,
  useUpdateProductImageMutation,
  useReorderProductImagesMutation,
  useRemoveProductImageMutation,
} = productsApi;
