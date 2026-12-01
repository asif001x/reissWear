import { usePermissions } from '../../hooks/usePermissions.js';

/**
 * Renders children only if the current user holds `permission`.
 * Hiding UI is not security: every admin endpoint enforces authorize() server-side.
 */
export default function Can({ permission, fallback = null, children }) {
  const { can } = usePermissions();
  return can(permission) ? children : fallback;
}
