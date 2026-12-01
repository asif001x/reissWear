import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { selectAuthStatus, sessionEnded, sessionStarted } from '../features/auth/authSlice.js';
import { apiClient, normalizeApiError } from './axios.js';

/**
 * RTK Query base query on top of the shared Axios instance (ADR-008).
 * Unwraps the API envelope: `data` is the payload; `meta` carries message/pagination.
 */
export const axiosBaseQuery =
  () =>
  async ({ url, method = 'GET', data, params, headers, timeout }, { signal } = {}) => {
    try {
      const response = await apiClient.request({
        url,
        method,
        data,
        params,
        headers,
        signal,
        // Uploads may take longer than the default timeout.
        ...(timeout && { timeout }),
      });
      const body = response.data;
      return {
        data: body?.data ?? null,
        meta: { status: response.status, message: body?.message, pagination: body?.meta },
      };
    } catch (error) {
      return { error: normalizeApiError(error) };
    }
  };

const SESSION_ERRORS = new Set([
  ERROR_CODES.UNAUTHENTICATED,
  ERROR_CODES.TOKEN_EXPIRED,
  ERROR_CODES.INVALID_TOKEN,
]);
// A 401 from these means "wrong credentials" or "no session", never "refresh and retry".
const NO_REFRESH = new Set([
  '/auth/login',
  '/auth/admin/login',
  '/auth/admin/accept-invite',
  '/auth/refresh',
  '/auth/logout',
  '/auth/session',
]);

const rawBaseQuery = axiosBaseQuery();
let refreshInFlight = null;

/**
 * True only when the API rejected the refresh token itself (missing, invalid, expired, revoked
 * or reused → 401; the API clears the cookies). 429, 5xx and network failures are temporary:
 * they say nothing about the session, so they must never sign the customer out.
 */
export const isRefreshRejected = (error) => error?.status === 401;

/**
 * POST /auth/refresh, single-flight: every caller that needs a refresh at the same moment
 * (session bootstrap, concurrent 401s) shares one request, so a rotated token is never raced.
 * Not tied to any caller's AbortSignal, because other callers are waiting on it too.
 */
export function refreshSession() {
  refreshInFlight ??= rawBaseQuery({ url: '/auth/refresh', method: 'POST' }, {}).finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

/**
 * Base query with session refresh. On a 401 session error it refreshes once (shared by every
 * request that fails at the same moment), then retries the original request once.
 * - refresh rejected (401): the session is over → 'anonymous'; nothing refreshes again until
 *   the next sign-in, so there are no refresh loops;
 * - refresh failed temporarily (429, 5xx, offline): the session is kept and the refresh error
 *   is returned, so the page shows a retryable error instead of a sign-in prompt.
 */
export async function baseQueryWithReauth(args, api, extraOptions) {
  const result = await rawBaseQuery(args, api, extraOptions);
  const { error } = result;
  if (
    error?.status !== 401 ||
    !SESSION_ERRORS.has(error.code) ||
    NO_REFRESH.has(args.url) ||
    selectAuthStatus(api.getState()) === 'anonymous'
  ) {
    return result;
  }

  const refreshed = await refreshSession();
  if (refreshed.error) {
    if (!isRefreshRejected(refreshed.error)) return { error: refreshed.error };
    api.dispatch(sessionEnded());
    return result;
  }
  api.dispatch(sessionStarted(refreshed.data.user));
  return rawBaseQuery(args, api, extraOptions);
}
