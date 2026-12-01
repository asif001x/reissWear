import { baseApi } from '../../api/baseApi.js';
import { userUpdated } from '../auth/authSlice.js';

/** /account: the signed-in customer's profile and address book. */
export const accountApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getProfile: build.query({
      query: () => ({ url: '/account/profile' }),
      transformResponse: (data) => data.user,
      providesTags: ['Profile'],
    }),
    updateProfile: build.mutation({
      query: (changes) => ({ url: '/account/profile', method: 'PATCH', data: changes }),
      transformResponse: (data) => data.user,
      invalidatesTags: ['Profile'],
      async onQueryStarted(arg, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled.catch(() => ({}));
        if (data) dispatch(userUpdated(data)); // header greeting etc. update immediately
      },
    }),

    getAddresses: build.query({
      query: () => ({ url: '/account/addresses' }),
      transformResponse: (data) => data.addresses,
      providesTags: ['Addresses'],
    }),
    addAddress: build.mutation({
      query: (address) => ({ url: '/account/addresses', method: 'POST', data: address }),
      invalidatesTags: ['Addresses'],
    }),
    updateAddress: build.mutation({
      query: ({ id, changes }) => ({
        url: `/account/addresses/${id}`,
        method: 'PATCH',
        data: changes,
      }),
      invalidatesTags: ['Addresses'],
    }),
    deleteAddress: build.mutation({
      query: (id) => ({ url: `/account/addresses/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Addresses'],
    }),
    setDefaultAddress: build.mutation({
      query: (id) => ({ url: `/account/addresses/${id}/default`, method: 'POST' }),
      invalidatesTags: ['Addresses'],
    }),
  }),
});

export const {
  useGetProfileQuery,
  useUpdateProfileMutation,
  useGetAddressesQuery,
  useAddAddressMutation,
  useUpdateAddressMutation,
  useDeleteAddressMutation,
  useSetDefaultAddressMutation,
} = accountApi;
