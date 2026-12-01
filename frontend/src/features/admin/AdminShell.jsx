import { ACCOUNT_TYPES } from '@shop/shared/constants/roles';
import ProtectedRoute from '../../components/common/ProtectedRoute.jsx';
import AdminLayout from '../../layouts/AdminLayout.jsx';

/** Lazy entry for /admin/*: staff-only guard + admin layout. */
export default function AdminShell() {
  return (
    <ProtectedRoute redirectTo="/admin/login" accountType={ACCOUNT_TYPES.STAFF}>
      <AdminLayout />
    </ProtectedRoute>
  );
}
