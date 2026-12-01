import { useSelector } from 'react-redux';
import { useGetSessionQuery } from './authApi.js';
import { selectAuthStatus, selectCurrentUser } from './authSlice.js';

/**
 * The current session as confirmed by the API. The first caller triggers GET /auth/session
 * (RTK Query de-duplicates it), which refreshes once only if a refresh cookie exists.
 * `error` is set only while the state is still unknown because of a temporary failure
 * (API unreachable, rate limited, 5xx); "not signed in" is not an error.
 */
export function useSession() {
  const status = useSelector(selectAuthStatus);
  const user = useSelector(selectCurrentUser);
  const { error, refetch } = useGetSessionQuery();
  return {
    status,
    user,
    isAuthenticated: status === 'authenticated',
    error: status === 'unknown' && error && error.status !== 401 ? error : null,
    retry: refetch,
  };
}
