import { Link, Navigate, Outlet, useLocation } from 'react-router';
import { ACCOUNT_TYPES } from '@shop/shared/constants/roles';
import { useLogoutMutation } from '../../features/auth/authApi.js';
import { useSession } from '../../features/auth/useSession.js';
import Alert from '../ui/Alert.jsx';
import Button from '../ui/Button.jsx';
import ErrorState from './ErrorState.jsx';
import PageLoader from './PageLoader.jsx';

/**
 * Signed in with the wrong kind of account (staff and customer accounts are separate). Says
 * which account is needed and offers a way out: the admin for staff, and signing out (the guard
 * then sends the visitor to the right sign-in page and back here).
 */
function WrongAccount({ user }) {
  const [logout, { isLoading }] = useLogoutMutation();
  const staff = user?.accountType === ACCOUNT_TYPES.STAFF;
  return (
    <div className="mx-auto max-w-xl p-6">
      <Alert tone="error" title="Access denied">
        {staff ? (
          <p>
            You are signed in with a staff account{user.email ? ` (${user.email})` : ''}. This page
            is for customer accounts: sign out and sign in with a customer account, or go back to
            the admin.
          </p>
        ) : (
          <p>
            This area is for staff accounts. You are signed in with a customer account
            {user?.email ? ` (${user.email})` : ''}.
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-3">
          {staff ? (
            <Link
              to="/admin"
              className="inline-flex h-10 items-center rounded-md bg-stone-900 px-4 text-sm font-medium text-white hover:bg-stone-800"
            >
              Go to admin dashboard
            </Link>
          ) : (
            <Link
              to="/account"
              className="inline-flex h-10 items-center rounded-md bg-stone-900 px-4 text-sm font-medium text-white hover:bg-stone-800"
            >
              Go to your account
            </Link>
          )}
          <Button variant="secondary" loading={isLoading} onClick={() => logout()}>
            Sign out
          </Button>
        </div>
      </Alert>
    </div>
  );
}

/**
 * Route guard driven by the session the API confirmed (GET /auth/session, with refresh). It only
 * decides what to render; the API enforces authentication on every request regardless.
 */
export default function ProtectedRoute({ redirectTo, accountType, children }) {
  const { status, user, error, retry } = useSession();
  const location = useLocation();

  if (status === 'unknown') {
    if (error) {
      return (
        <div className="mx-auto max-w-xl p-6">
          <ErrorState title="We couldn't check your session" error={error} onRetry={retry} />
        </div>
      );
    }
    return <PageLoader />;
  }

  if (status !== 'authenticated') {
    const from = `${location.pathname}${location.search}`;
    return <Navigate to={redirectTo} replace state={{ from }} />;
  }

  if (accountType && user?.accountType !== accountType) return <WrongAccount user={user} />;

  return children ?? <Outlet />;
}
