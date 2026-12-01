import { baseApi } from '../../../api/baseApi.js';
import { cleanParams, toPage } from '../../../api/params.js';

/**
 * Inventory (docs/API_DOCUMENTATION.md §10, Phase 3). Reading needs `inventory:read`,
 * adjusting `inventory:update`. Every adjustment carries an `Idempotency-Key`: sending the
 * same key again (a retry after a timeout) returns the first result instead of changing stock
 * twice.
 */
export const inventoryApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    /** GET /admin/inventory?page&limit&q&stock&categoryId&brandId&productId → variant rows */
    listInventory: build.query({
      query: (params) => ({ url: '/admin/inventory', params: cleanParams(params) }),
      transformResponse: toPage,
      providesTags: ['Inventory'],
    }),
    /** GET /admin/inventory/movements?page&limit&productId&variantId&reason */
    listMovements: build.query({
      query: (params) => ({ url: '/admin/inventory/movements', params: cleanParams(params) }),
      transformResponse: toPage,
      providesTags: ['Inventory'],
    }),
    /** { idempotencyKey, productId, variantId, delta | setTo, reason, note } */
    adjustStock: build.mutation({
      query: ({ idempotencyKey, ...body }) => ({
        url: '/admin/inventory/adjust',
        method: 'POST',
        data: body,
        headers: { 'Idempotency-Key': idempotencyKey },
      }),
      // The product's stock figures changed too.
      invalidatesTags: (result, error, { productId }) =>
        result
          ? [
              'Inventory',
              { type: 'Product', id: 'LIST' },
              { type: 'Product', id: productId },
              'AuditLog',
            ]
          : [],
    }),
  }),
});

export const { useListInventoryQuery, useListMovementsQuery, useAdjustStockMutation } =
  inventoryApi;
