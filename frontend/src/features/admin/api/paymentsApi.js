import { baseApi } from '../../../api/baseApi.js';
import { cleanParams, toPage } from '../../../api/params.js';

/**
 * Manual payment verification and payment methods (Phase 8). Reading needs `payment:read`;
 * review/approve `payment:verify`; reject `payment:reject`; methods `payment_method:*`. The API
 * checks every decision again (a second or concurrent approval gets 409).
 */
const LIST = { type: 'Payment', id: 'LIST' };
const METHODS = { type: 'PaymentMethod', id: 'LIST' };

const decision = (path) => ({
  query: ({ paymentId, ...data }) => ({
    url: `/admin/payments/${paymentId}/${path}`,
    method: 'POST',
    data,
  }),
  // Approving or rejecting changes the order (payment status) and the audit log too.
  invalidatesTags: (result, error, { paymentId }) => [
    LIST,
    { type: 'Payment', id: paymentId },
    'AdminOrder',
    'AuditLog',
  ],
});

export const adminPaymentsApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    listAdminPayments: build.query({
      query: (params) => ({ url: '/admin/payments', params: cleanParams(params) }),
      transformResponse: toPage,
      providesTags: [LIST],
    }),
    getPaymentStats: build.query({
      query: () => ({ url: '/admin/payments/stats' }),
      transformResponse: (data) => data.stats,
      providesTags: [LIST],
    }),
    getAdminPayment: build.query({
      query: (paymentId) => ({ url: `/admin/payments/${paymentId}` }),
      providesTags: (result, error, paymentId) => [{ type: 'Payment', id: paymentId }],
    }),
    startPaymentReview: build.mutation(decision('review')),
    approvePayment: build.mutation(decision('approve')),
    rejectPayment: build.mutation(decision('reject')),

    listPaymentMethods: build.query({
      query: () => ({ url: '/admin/payment-methods' }),
      transformResponse: (data) => data.methods,
      providesTags: [METHODS],
    }),
    createPaymentMethod: build.mutation({
      query: (data) => ({ url: '/admin/payment-methods', method: 'POST', data }),
      transformResponse: (data) => data.method,
      invalidatesTags: [METHODS, 'AuditLog'],
    }),
    updatePaymentMethod: build.mutation({
      query: ({ methodId, ...data }) => ({
        url: `/admin/payment-methods/${methodId}`,
        method: 'PATCH',
        data,
      }),
      transformResponse: (data) => data.method,
      invalidatesTags: [METHODS, 'AuditLog'],
    }),
    deletePaymentMethod: build.mutation({
      query: (methodId) => ({ url: `/admin/payment-methods/${methodId}`, method: 'DELETE' }),
      invalidatesTags: [METHODS, 'AuditLog'],
    }),
    reorderPaymentMethods: build.mutation({
      query: (methodIds) => ({
        url: '/admin/payment-methods/order',
        method: 'PATCH',
        data: { methodIds },
      }),
      transformResponse: (data) => data.methods,
      invalidatesTags: [METHODS, 'AuditLog'],
    }),
  }),
});

export const {
  useListAdminPaymentsQuery,
  useGetPaymentStatsQuery,
  useGetAdminPaymentQuery,
  useStartPaymentReviewMutation,
  useApprovePaymentMutation,
  useRejectPaymentMutation,
  useListPaymentMethodsQuery,
  useCreatePaymentMethodMutation,
  useUpdatePaymentMethodMutation,
  useDeletePaymentMethodMutation,
  useReorderPaymentMethodsMutation,
} = adminPaymentsApi;
