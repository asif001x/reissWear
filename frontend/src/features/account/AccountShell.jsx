import { ACCOUNT_TYPES } from '@shop/shared/constants/roles';
import ProtectedRoute from '../../components/common/ProtectedRoute.jsx';
import AccountLayout from '../../layouts/AccountLayout.jsx';

/** Lazy entry for /account/*: signed-in customers only; others go to /login and come back. */
export default function AccountShell() {
  return (
    <ProtectedRoute redirectTo="/login" accountType={ACCOUNT_TYPES.CUSTOMER}>
      <AccountLayout />
    </ProtectedRoute>
  );
}
