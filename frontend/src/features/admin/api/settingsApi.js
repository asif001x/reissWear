import { baseApi } from '../../../api/baseApi.js';

/**
 * Global store settings (`settings:read` / `settings:update`). The page always shows the value
 * the API returned: after a save the cache is replaced with the server's response, never with
 * what the form sent.
 */
const TAG = { type: 'Settings', id: 'GLOBAL' };
const STEADFAST = { type: 'Settings', id: 'STEADFAST' };

export const adminSettingsApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getAdminSettings: build.query({
      query: () => ({ url: '/admin/settings' }),
      transformResponse: (data) => data.settings,
      providesTags: [TAG],
    }),
    updateAdminSettings: build.mutation({
      query: (data) => ({ url: '/admin/settings', method: 'PATCH', data }),
      transformResponse: (data) => data.settings,
      async onQueryStarted(arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(adminSettingsApi.util.upsertQueryData('getAdminSettings', undefined, data));
        } catch {
          // Failed: the cached (persisted) value stays as it was.
        }
      },
      // The storefront header/footer (GET /settings/public) refetches with the new values.
      invalidatesTags: ['AuditLog', 'StoreIdentity', STEADFAST, 'AdminOrder'],
    }),
    // Steadfast courier: state (configured on the server, webhook, last check) and the check.
    getSteadfastStatus: build.query({
      query: () => ({ url: '/admin/courier/steadfast' }),
      transformResponse: (data) => data.steadfast,
      providesTags: [STEADFAST],
    }),
    verifySteadfast: build.mutation({
      query: () => ({ url: '/admin/courier/steadfast/verify', method: 'POST' }),
      transformResponse: (data) => data.steadfast,
      async onQueryStarted(arg, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled.catch(() => ({}));
        if (data)
          dispatch(adminSettingsApi.util.upsertQueryData('getSteadfastStatus', undefined, data));
      },
      invalidatesTags: ['AuditLog'],
    }),
    // Optional emails ON/OFF (Super Admin only: `email_notifications:manage`).
    updateEmailNotifications: build.mutation({
      query: (data) => ({ url: '/admin/settings/email-notifications', method: 'PATCH', data }),
      transformResponse: (data) => data.settings,
      async onQueryStarted(arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(adminSettingsApi.util.upsertQueryData('getAdminSettings', undefined, data));
        } catch {
          // Failed: the cached (persisted) value stays as it was.
        }
      },
      invalidatesTags: ['AuditLog'],
    }),
  }),
});

export const {
  useGetAdminSettingsQuery,
  useUpdateAdminSettingsMutation,
  useUpdateEmailNotificationsMutation,
  useGetSteadfastStatusQuery,
  useVerifySteadfastMutation,
} = adminSettingsApi;
