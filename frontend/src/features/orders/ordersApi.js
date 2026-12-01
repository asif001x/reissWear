import { baseApi } from '../../api/baseApi.js';
import { cleanParams, toPage } from '../../api/params.js';

// A guest order (no account) is reached with its private key: `/orders/guest/...` and the
// `X-Order-Key` header. The order actions below take an optional `guestKey` for that.
const base = (guestKey) => (guestKey ? '/orders/guest' : '/orders');
const keyHeader = (guestKey) => (guestKey ? { headers: { 'X-Order-Key': guestKey } } : {});

/** The signed-in customer's own orders (Phase 7). The API scopes every call to the session. */
export const ordersApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getMyOrders: build.query({
      query: (params) => ({ url: '/orders', params: cleanParams(params) }),
      transformResponse: toPage,
      providesTags: ['Order'],
    }),
    getMyOrder: build.query({
      query: (orderNumber) => ({ url: `/orders/${orderNumber}` }),
      transformResponse: (data) => data.order,
      providesTags: (result, error, orderNumber) => [{ type: 'Order', id: orderNumber }],
    }),
    /** A guest order, opened with its key: `{ orderNumber, key }`. */
    getGuestOrder: build.query({
      query: ({ orderNumber, key }) => ({
        url: `/orders/guest/${orderNumber}`,
        ...keyHeader(key),
      }),
      transformResponse: (data) => data.order,
      providesTags: (result, error, { orderNumber }) => [{ type: 'Order', id: orderNumber }],
    }),
    /**
     * Order number + phone → a guest order `{ access: 'full', order, guestKey }` (a new key), or
     * an account order's status only `{ access: 'status', tracking }` (no key, no details).
     */
    lookupGuestOrder: build.mutation({
      query: (body) => ({ url: '/orders/guest/lookup', method: 'POST', data: body }),
      transformResponse: (data) =>
        data.access === 'status'
          ? { access: 'status', tracking: data.tracking }
          : { access: 'full', order: data.order, guestKey: data.guestKey },
    }),
    cancelMyOrder: build.mutation({
      query: ({ orderNumber, reason, guestKey }) => ({
        url: `${base(guestKey)}/${orderNumber}/cancel`,
        method: 'POST',
        data: reason ? { reason } : {},
        ...keyHeader(guestKey),
      }),
      transformResponse: (data) => data.order,
      invalidatesTags: (result, error, { orderNumber }) => [
        'Order',
        { type: 'Order', id: orderNumber },
      ],
    }),
    // Manual payments (Phase 8). The amount is never sent: the API takes it from the order.
    submitPayment: build.mutation({
      query: ({ orderNumber, transactionId, senderPhone, reference, file, guestKey }) => {
        const data = new FormData();
        if (transactionId) data.append('transactionId', transactionId);
        if (senderPhone) data.append('senderPhone', senderPhone);
        if (reference) data.append('reference', reference);
        if (file) data.append('file', file);
        return {
          url: `${base(guestKey)}/${orderNumber}/payments`,
          method: 'POST',
          data,
          ...keyHeader(guestKey),
        };
      },
      transformResponse: (data) => data.submission,
      invalidatesTags: (result, error, { orderNumber }) => [
        'Order',
        { type: 'Order', id: orderNumber },
      ],
    }),
    withdrawPayment: build.mutation({
      query: ({ orderNumber, submissionId, guestKey }) => ({
        url: `${base(guestKey)}/${orderNumber}/payments/${submissionId}/withdraw`,
        method: 'POST',
        data: {},
        ...keyHeader(guestKey),
      }),
      transformResponse: (data) => data.submission,
      invalidatesTags: (result, error, { orderNumber }) => [
        'Order',
        { type: 'Order', id: orderNumber },
      ],
    }),
  }),
});

export const {
  useGetMyOrdersQuery,
  useGetMyOrderQuery,
  useLazyGetMyOrderQuery,
  useGetGuestOrderQuery,
  useLookupGuestOrderMutation,
  useCancelMyOrderMutation,
  useSubmitPaymentMutation,
  useWithdrawPaymentMutation,
} = ordersApi;
