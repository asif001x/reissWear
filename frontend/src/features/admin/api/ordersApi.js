import { baseApi } from '../../../api/baseApi.js';
import { cleanParams, toPage } from '../../../api/params.js';

/**
 * Admin orders and shipping methods (Phases 6–7). Reading orders needs `order:read`; status
 * changes and payments `order:update`; cancelling `order:cancel`; notes `order:note`; shipping
 * methods `shipping:read` / `shipping:manage`. The API checks every transition again; the UI
 * only offers the actions the order's `actions` say are possible.
 */
const ORDER_LIST = { type: 'AdminOrder', id: 'LIST' };

const orderChange = (query) => ({
  query,
  transformResponse: (data) => data.order,
  async onQueryStarted(arg, { dispatch, queryFulfilled }) {
    const { data } = await queryFulfilled.catch(() => ({}));
    if (data) dispatch(adminOrdersApi.util.upsertQueryData('getAdminOrder', data.id, data));
  },
  // A conflict means someone else changed the order: reload it either way.
  invalidatesTags: (result, error, { orderId }) => [
    ORDER_LIST,
    ...(error ? [{ type: 'AdminOrder', id: orderId }] : []),
    'AuditLog',
    'Inventory',
  ],
});

export const adminOrdersApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    listAdminOrders: build.query({
      query: (params) => ({ url: '/admin/orders', params: cleanParams(params) }),
      transformResponse: toPage,
      providesTags: [ORDER_LIST],
    }),
    getAdminOrder: build.query({
      query: (orderId) => ({ url: `/admin/orders/${orderId}` }),
      transformResponse: (data) => data.order,
      providesTags: (result, error, orderId) => [{ type: 'AdminOrder', id: orderId }],
    }),
    changeOrderStatus: build.mutation(
      orderChange(({ orderId, status, note }) => ({
        url: `/admin/orders/${orderId}/status`,
        method: 'POST',
        data: { status, ...(note && { note }) },
      })),
    ),
    cancelAdminOrder: build.mutation(
      orderChange(({ orderId, reason }) => ({
        url: `/admin/orders/${orderId}/cancel`,
        method: 'POST',
        data: { reason },
      })),
    ),
    recordOrderPayment: build.mutation(
      orderChange(({ orderId, note }) => ({
        url: `/admin/orders/${orderId}/payment`,
        method: 'POST',
        data: { status: 'paid', ...(note && { note }) },
      })),
    ),
    addOrderNote: build.mutation(
      orderChange(({ orderId, body }) => ({
        url: `/admin/orders/${orderId}/notes`,
        method: 'POST',
        data: { body },
      })),
    ),

    // Courier (Steadfast). Each answer is the updated order; a failure reloads it (the API
    // records refusals and uncertain sends on the order).
    sendToSteadfast: build.mutation(
      orderChange(({ orderId }) => ({
        url: `/admin/orders/${orderId}/courier/send`,
        method: 'POST',
      })),
    ),
    refreshCourierStatus: build.mutation(
      orderChange(({ orderId }) => ({
        url: `/admin/orders/${orderId}/courier/refresh`,
        method: 'POST',
      })),
    ),
    reconcileCourier: build.mutation(
      orderChange(({ orderId }) => ({
        url: `/admin/orders/${orderId}/courier/reconcile`,
        method: 'POST',
      })),
    ),
    bulkSendToSteadfast: build.mutation({
      query: (orderIds) => ({
        url: '/admin/courier/steadfast/bulk',
        method: 'POST',
        data: { orderIds },
      }),
      invalidatesTags: (result, error, orderIds) => [
        ORDER_LIST,
        ...orderIds.map((id) => ({ type: 'AdminOrder', id })),
        'AuditLog',
      ],
    }),
    getCourierFraudCheck: build.query({
      query: (orderId) => ({ url: `/admin/orders/${orderId}/courier/fraud-check` }),
      transformResponse: (data) => data.fraudCheck,
      keepUnusedDataFor: 0,
    }),

    listShippingMethods: build.query({
      query: () => ({ url: '/admin/shipping-methods' }),
      transformResponse: (data) => data.methods,
      providesTags: ['ShippingMethod'],
    }),
    createShippingMethod: build.mutation({
      query: (body) => ({ url: '/admin/shipping-methods', method: 'POST', data: body }),
      transformResponse: (data) => data.method,
      invalidatesTags: (result) => (result ? ['ShippingMethod', 'AuditLog'] : []),
    }),
    updateShippingMethod: build.mutation({
      query: ({ id, changes }) => ({
        url: `/admin/shipping-methods/${id}`,
        method: 'PATCH',
        data: changes,
      }),
      transformResponse: (data) => data.method,
      invalidatesTags: (result) => (result ? ['ShippingMethod', 'AuditLog'] : []),
    }),
  }),
});

export const {
  useListAdminOrdersQuery,
  useGetAdminOrderQuery,
  useChangeOrderStatusMutation,
  useCancelAdminOrderMutation,
  useRecordOrderPaymentMutation,
  useAddOrderNoteMutation,
  useSendToSteadfastMutation,
  useRefreshCourierStatusMutation,
  useReconcileCourierMutation,
  useBulkSendToSteadfastMutation,
  useLazyGetCourierFraudCheckQuery,
  useListShippingMethodsQuery,
  useCreateShippingMethodMutation,
  useUpdateShippingMethodMutation,
} = adminOrdersApi;
