import { baseApi } from '../../api/baseApi.js';

/**
 * Checkout (Phase 6). The quote is calculated by the server from the customer's server cart:
 * the page only chooses the address and the delivery option. Placing an order sends an
 * `Idempotency-Key`; a retry with the same key returns the order created first.
 */
export const checkoutApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getCheckoutQuote: build.query({
      query: (body) => ({ url: '/checkout/quote', method: 'POST', data: body }),
      transformResponse: (data) => data.quote,
      providesTags: ['Cart'],
    }),
    placeOrder: build.mutation({
      query: ({ body, idempotencyKey }) => ({
        url: '/orders',
        method: 'POST',
        data: body,
        headers: { 'Idempotency-Key': idempotencyKey },
      }),
      transformResponse: (data) => data.order,
      // A refusal (stock, price, availability) means the cart and quote must be reloaded. On
      // success the confirmation page reloads the (now empty) cart once the checkout page is
      // gone, so the quote is not re-requested for an empty cart.
      invalidatesTags: (result, error) => (error ? ['Cart'] : ['Order']),
    }),
    // Guest checkout (no account): the bag lines are sent with the request.
    getGuestCheckoutQuote: build.query({
      query: (body) => ({ url: '/checkout/guest/quote', method: 'POST', data: body }),
      transformResponse: (data) => data.quote,
    }),
    /** Returns `{ order, guestKey }`: the key opens the order later (shown once). */
    placeGuestOrder: build.mutation({
      query: ({ body, idempotencyKey }) => ({
        url: '/orders/guest',
        method: 'POST',
        data: body,
        headers: { 'Idempotency-Key': idempotencyKey },
      }),
      transformResponse: (data) => ({ order: data.order, guestKey: data.guestKey }),
    }),
  }),
});

export const {
  useGetCheckoutQuoteQuery,
  usePlaceOrderMutation,
  useGetGuestCheckoutQuoteQuery,
  usePlaceGuestOrderMutation,
} = checkoutApi;
