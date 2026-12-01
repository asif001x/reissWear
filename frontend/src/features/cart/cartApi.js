import { baseApi } from '../../api/baseApi.js';

/**
 * Cart API (Phase 5). Signed-in customers have a server cart (GET /cart and the item
 * mutations); every mutation answers with the whole priced cart, which replaces the cached
 * one, so totals shown are always the server's. Guests price their browser bag with
 * POST /cart/price. Nothing here computes a price.
 */
const writeCart = (dispatch, cart) =>
  dispatch(cartApi.util.upsertQueryData('getCart', undefined, cart));

const cartMutation = (query) => ({
  query,
  transformResponse: (data) => data.cart,
  async onQueryStarted(arg, { dispatch, queryFulfilled }) {
    const { data } = await queryFulfilled.catch(() => ({}));
    if (data) writeCart(dispatch, data);
  },
  // A refused change (stock, availability) may mean the cart is out of date: reload it.
  invalidatesTags: (result, error) => (error ? ['Cart'] : []),
});

export const cartApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getCart: build.query({
      query: () => ({ url: '/cart' }),
      transformResponse: (data) => data.cart,
      providesTags: ['Cart'],
    }),
    addCartItem: build.mutation(
      cartMutation((item) => ({ url: '/cart/items', method: 'POST', data: item })),
    ),
    updateCartItem: build.mutation(
      cartMutation(({ id, quantity }) => ({
        url: `/cart/items/${id}`,
        method: 'PATCH',
        data: { quantity },
      })),
    ),
    removeCartItem: build.mutation(
      cartMutation((id) => ({ url: `/cart/items/${id}`, method: 'DELETE' })),
    ),
    clearCart: build.mutation(cartMutation(() => ({ url: '/cart', method: 'DELETE' }))),
    revalidateCart: build.mutation(
      cartMutation(() => ({ url: '/cart/revalidate', method: 'POST' })),
    ),
    mergeCart: build.mutation(
      cartMutation((items) => ({ url: '/cart/merge', method: 'POST', data: { items } })),
    ),
    /** Guest bag: priced by the server, stored nowhere but the browser. */
    priceGuestCart: build.query({
      query: (items) => ({ url: '/cart/price', method: 'POST', data: { items } }),
      transformResponse: (data) => data.cart,
    }),
  }),
});

export const {
  useGetCartQuery,
  useAddCartItemMutation,
  useUpdateCartItemMutation,
  useRemoveCartItemMutation,
  useClearCartMutation,
  useRevalidateCartMutation,
  useMergeCartMutation,
  usePriceGuestCartQuery,
} = cartApi;
