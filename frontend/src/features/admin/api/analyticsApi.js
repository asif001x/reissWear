import { baseApi } from '../../../api/baseApi.js';

/**
 * Dashboard analytics (`analytics:read`). Every figure is computed by the API from the orders
 * collection; the UI only formats it. Order and payment changes invalidate `AdminOrder`, so
 * the figures refresh after staff record a payment or cancel an order.
 */
export const analyticsApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getSalesAnalytics: build.query({
      query: (period) => ({ url: '/admin/analytics/sales', params: { period } }),
      transformResponse: (data) => data.sales,
      providesTags: ['Analytics', 'AdminOrder'],
    }),
    getTopProducts: build.query({
      query: ({ period, limit = 5 }) => ({
        url: '/admin/analytics/top-products',
        params: { period, limit },
      }),
      transformResponse: (data) => data.topProducts,
      providesTags: ['Analytics', 'AdminOrder'],
    }),
  }),
});

export const { useGetSalesAnalyticsQuery, useGetTopProductsQuery } = analyticsApi;
