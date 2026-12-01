import { ALL_PERMISSIONS, PERMISSIONS as P } from './permissions.js';

export const ACCOUNT_TYPES = Object.freeze({ CUSTOMER: 'customer', STAFF: 'staff' });

export const SYSTEM_ROLES = Object.freeze({
  SUPER_ADMIN: 'super_admin',
  ADMIN: 'admin',
  CATALOG_MANAGER: 'catalog_manager',
  ORDER_MANAGER: 'order_manager',
  SUPPORT: 'support',
});

const byResource = (...resources) =>
  ALL_PERMISSIONS.filter((p) => resources.includes(p.split(':')[0]));

// Default permission sets seeded for system roles (docs/API_DOCUMENTATION.md §11).
// super_admin is implicit "all" and is resolved by hasPermission(), not only by this list.
export const SYSTEM_ROLE_PERMISSIONS = Object.freeze({
  [SYSTEM_ROLES.SUPER_ADMIN]: ALL_PERMISSIONS,
  [SYSTEM_ROLES.ADMIN]: ALL_PERMISSIONS.filter(
    (p) => p !== P.ROLE_MANAGE && p !== P.STAFF_MANAGE && p !== P.EMAIL_NOTIFICATIONS_MANAGE,
  ),
  [SYSTEM_ROLES.CATALOG_MANAGER]: [
    ...byResource('product', 'category', 'brand', 'inventory', 'banner', 'discount', 'media'),
    P.DASHBOARD_READ,
  ],
  [SYSTEM_ROLES.ORDER_MANAGER]: [
    ...byResource('order'),
    P.CUSTOMER_READ,
    // Phase 8: verify or reject manual payments and see how methods are configured.
    P.PAYMENT_READ,
    P.PAYMENT_VERIFY,
    P.PAYMENT_REJECT,
    P.PAYMENT_METHOD_READ,
    P.SHIPPING_READ,
    P.INVENTORY_READ,
    P.DASHBOARD_READ,
  ],
  // Support reads orders and leaves internal notes; status changes, cancellations and
  // refunds stay with order managers (Phase 7).
  [SYSTEM_ROLES.SUPPORT]: [
    P.ORDER_READ,
    P.ORDER_NOTE,
    P.CUSTOMER_READ,
    // Phase 8: read-only view of payment submissions (to answer customers).
    P.PAYMENT_READ,
    ...byResource('review'),
    P.DASHBOARD_READ,
  ],
});

/**
 * Permissions only the listed roles may hold. Changing store settings (`settings:update`) is
 * reserved for the Super Admin and Admin roles, and switching optional emails on or off
 * (`email_notifications:manage`) for the Super Admin alone: they cannot be granted to any other
 * role, system or custom, and `hasPermission` ignores them on any other role even if a role
 * document in the database lists them.
 */
export const RESERVED_PERMISSIONS = Object.freeze({
  [P.SETTINGS_UPDATE]: Object.freeze([SYSTEM_ROLES.SUPER_ADMIN, SYSTEM_ROLES.ADMIN]),
  [P.EMAIL_NOTIFICATIONS_MANAGE]: Object.freeze([SYSTEM_ROLES.SUPER_ADMIN]),
});

/** Whether a role (by slug) may hold `permission` at all. */
export const roleMayHold = (roleSlug, permission) =>
  !RESERVED_PERMISSIONS[permission] || RESERVED_PERMISSIONS[permission].includes(roleSlug);

/**
 * Single permission check shared by the API (enforcement) and the SPA (UI hiding only).
 * @param {{ role?: string, permissions?: string[] } | null | undefined} user
 * @param {string} permission
 * @returns {boolean}
 */
export function hasPermission(user, permission) {
  if (!user) return false;
  if (user.role === SYSTEM_ROLES.SUPER_ADMIN) return true;
  if (!roleMayHold(user.role, permission)) return false;
  return Array.isArray(user.permissions) && user.permissions.includes(permission);
}
