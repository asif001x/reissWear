import { SYSTEM_ROLES, hasPermission } from '@shop/shared/constants/roles';

// Client mirrors of the API guards (docs/SECURITY.md §3), used only to disable controls and
// explain why. The API enforces every rule regardless of what the UI allows.

const isSuperAdmin = (user) => user?.role === SYSTEM_ROLES.SUPER_ADMIN;

/** Why `user` cannot assign `role`, or null if they can. */
export function assignRoleBlocker(user, role) {
  if (!role) return null;
  if (role.slug === SYSTEM_ROLES.SUPER_ADMIN && !isSuperAdmin(user)) {
    return 'Only a Super Admin can assign the Super Admin role.';
  }
  if (!role.permissions.every((p) => hasPermission(user, p))) {
    return 'This role has permissions you do not have.';
  }
  return null;
}

/**
 * Why `user` cannot manage the staff member `staff` (whose current role is `role`, if known),
 * or null. `role` may be unknown when the user cannot read roles; the API still decides.
 */
export function manageStaffBlocker(user, staff, role) {
  if (!user || !staff) return null;
  if (staff.id === user.id) return 'You cannot change or remove your own account.';
  if (staff.role?.slug === SYSTEM_ROLES.SUPER_ADMIN && !isSuperAdmin(user)) {
    return 'Only a Super Admin can manage a Super Admin.';
  }
  if (role && !role.permissions.every((p) => hasPermission(user, p))) {
    return 'This staff member has permissions you do not have.';
  }
  return null;
}

/** Permissions `user` may add to a role (removing is always allowed by the API). */
export const canGrant = (user, permission) => hasPermission(user, permission);
