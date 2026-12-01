import { baseApi } from '../../api/baseApi.js';
import { isRefreshRejected, refreshSession } from '../../api/baseQuery.js';
import { sessionEnded, sessionStarted } from './authSlice.js';

/**
 * A sign-in response (customer or staff) starts a new client session: nothing cached from a
 * previous user survives, and the session query is primed with the user the API returned.
 */
async function startSessionFrom(queryFulfilled, dispatch) {
  const { data } = await queryFulfilled.catch(() => ({}));
  if (!data) return;
  dispatch(baseApi.util.resetApiState());
  dispatch(sessionStarted(data.user));
  dispatch(authApi.util.upsertQueryData('getSession', undefined, data));
}

/** Ends the client session and drops every cached response that belonged to the old user. */
const endSession = (dispatch) => {
  dispatch(sessionEnded());
  dispatch(baseApi.util.resetApiState());
};

export const authApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    /**
     * Session bootstrap: the source of truth for "am I signed in?" (ADR-013).
     * GET /auth/session answers 200 for everyone. Only when the access token is not valid but a
     * refresh cookie exists (`canRefresh`) is POST /auth/refresh tried, once, so anonymous
     * visitors never call it. Result `{ user }`: a user → signed in; null → anonymous.
     * A temporary refresh failure (429, 5xx, offline) is returned as an error: the auth state
     * stays as it was, and `useSession` offers a retry.
     */
    getSession: build.query({
      async queryFn(arg, api, extraOptions, baseQuery) {
        const result = await baseQuery({ url: '/auth/session' });
        if (result.error) return { error: result.error };
        const { user, canRefresh } = result.data;
        if (user || !canRefresh) return { data: { user: user ?? null } };

        const refreshed = await refreshSession();
        if (!refreshed.error) return { data: { user: refreshed.data.user } };
        if (isRefreshRejected(refreshed.error)) return { data: { user: null } };
        return { error: refreshed.error };
      },
      providesTags: ['Session'],
      async onQueryStarted(arg, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled.catch(() => ({}));
        if (!data) return; // temporary failure: keep the current state
        dispatch(data.user ? sessionStarted(data.user) : sessionEnded());
      },
    }),

    login: build.mutation({
      query: (body) => ({ url: '/auth/login', method: 'POST', data: body }),
      onQueryStarted: (arg, { dispatch, queryFulfilled }) =>
        startSessionFrom(queryFulfilled, dispatch),
    }),

    /** Staff sign-in (POST /auth/admin/login): same cookies and session state as customers. */
    adminLogin: build.mutation({
      query: (body) => ({ url: '/auth/admin/login', method: 'POST', data: body }),
      onQueryStarted: (arg, { dispatch, queryFulfilled }) =>
        startSessionFrom(queryFulfilled, dispatch),
    }),

    /** Sets the first password for a staff invitation. Does not sign in. */
    acceptInvite: build.mutation({
      query: (body) => ({ url: '/auth/admin/accept-invite', method: 'POST', data: body }),
    }),

    logout: build.mutation({
      query: () => ({ url: '/auth/logout', method: 'POST' }),
      async onQueryStarted(arg, { dispatch, queryFulfilled }) {
        // Even if the request fails (e.g. offline) the local session must end.
        await queryFulfilled.catch(() => {});
        endSession(dispatch);
      },
    }),

    register: build.mutation({
      query: (body) => ({ url: '/auth/register', method: 'POST', data: body }),
    }),
    verifyEmail: build.mutation({
      query: (token) => ({ url: '/auth/verify-email', method: 'POST', data: { token } }),
    }),
    resendVerification: build.mutation({
      query: (email) => ({ url: '/auth/resend-verification', method: 'POST', data: { email } }),
    }),
    forgotPassword: build.mutation({
      query: (email) => ({ url: '/auth/forgot-password', method: 'POST', data: { email } }),
    }),
    resetPassword: build.mutation({
      query: (body) => ({ url: '/auth/reset-password', method: 'POST', data: body }),
      async onQueryStarted(arg, { dispatch, queryFulfilled }) {
        // The API revoked every session: sign in again with the new password.
        const { data } = await queryFulfilled.catch(() => ({}));
        if (data !== undefined) endSession(dispatch);
      },
    }),
    changePassword: build.mutation({
      query: (body) => ({ url: '/auth/change-password', method: 'POST', data: body }),
    }),
  }),
});

export const {
  useGetSessionQuery,
  useLoginMutation,
  useAdminLoginMutation,
  useAcceptInviteMutation,
  useLogoutMutation,
  useRegisterMutation,
  useVerifyEmailMutation,
  useResendVerificationMutation,
  useForgotPasswordMutation,
  useResetPasswordMutation,
  useChangePasswordMutation,
} = authApi;
