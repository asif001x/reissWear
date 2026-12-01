import { PERMISSIONS } from '@shop/shared/constants/permissions';

/**
 * Sidebar entries. An entry with a `permission` is shown only to staff holding it (UI only;
 * the API enforces it). The dashboard is every staff member's landing page. Add an entry here
 * when the matching admin page and endpoints exist.
 */
export const ADMIN_NAVIGATION = [
  { to: '/admin', label: 'Dashboard', icon: 'home', end: true },
  { to: '/admin/orders', label: 'Orders', icon: 'bag', permission: PERMISSIONS.ORDER_READ },
  {
    to: '/admin/payments',
    label: 'Payments',
    icon: 'card',
    permission: PERMISSIONS.PAYMENT_READ,
  },
  {
    to: '/admin/products',
    label: 'Products',
    icon: 'box',
    permission: PERMISSIONS.PRODUCT_READ,
  },
  {
    to: '/admin/categories',
    label: 'Categories',
    icon: 'folder',
    permission: PERMISSIONS.CATEGORY_READ,
  },
  { to: '/admin/brands', label: 'Brands', icon: 'tag', permission: PERMISSIONS.BRAND_READ },
  {
    to: '/admin/inventory',
    label: 'Inventory',
    icon: 'layers',
    permission: PERMISSIONS.INVENTORY_READ,
  },
  {
    to: '/admin/shipping',
    label: 'Shipping',
    icon: 'truck',
    permission: PERMISSIONS.SHIPPING_READ,
  },
  {
    to: '/admin/payment-methods',
    label: 'Payment methods',
    icon: 'key',
    permission: PERMISSIONS.PAYMENT_METHOD_READ,
  },
  {
    to: '/admin/newsletter',
    label: 'Newsletter',
    icon: 'mail',
    permission: PERMISSIONS.CUSTOMER_READ,
  },
  { to: '/admin/staff', label: 'Staff', icon: 'users', permission: PERMISSIONS.STAFF_MANAGE },
  {
    to: '/admin/roles',
    label: 'Roles & permissions',
    icon: 'key',
    permission: PERMISSIONS.ROLE_READ,
  },
  { to: '/admin/audit-logs', label: 'Audit log', icon: 'list', permission: PERMISSIONS.AUDIT_READ },
  {
    to: '/admin/settings',
    label: 'Settings',
    icon: 'shield',
    permission: PERMISSIONS.SETTINGS_READ,
  },
];

/** Modules planned in later roadmap phases. Shown as "not available yet", never as data. */
export const UPCOMING_MODULES = [
  { label: 'Customers & reviews', phase: 'a later phase', icon: 'user' },
  { label: 'Coupons & discounts', phase: 'a later phase', icon: 'tag' },
  { label: 'Reports & CSV export', phase: 'Phase 9', icon: 'list' },
  { label: 'Commerce, tax & SEO settings', phase: 'Phase 9', icon: 'shield' },
];
