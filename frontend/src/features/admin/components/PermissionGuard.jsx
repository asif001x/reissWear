import { usePermissions } from '../../../hooks/usePermissions.js';
import { AdminForbidden } from './AdminStates.jsx';

/**
 * Page-level permission check: renders `children` only if the user holds every permission in
 * `permission` (a string or an array), otherwise the access state. UI only: the API enforces
 * it on every request.
 */
export default function PermissionGuard({ permission, children }) {
  const { canAll } = usePermissions();
  return canAll(permission) ? children : <AdminForbidden />;
}
