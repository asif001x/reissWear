import { ALL_AUDIT_ACTIONS } from '@shop/shared/constants/audit';
import { ALL_PERMISSIONS } from '@shop/shared/constants/permissions';

// Readable names for the shared catalogues. The identifiers themselves come only from
// @shop/shared; an identifier without a label here falls back to a generated one.

const RESOURCES = {
  dashboard: 'Dashboard',
  analytics: 'Analytics',
  product: 'Products',
  category: 'Categories',
  brand: 'Brands',
  inventory: 'Inventory',
  order: 'Orders',
  customer: 'Customers',
  coupon: 'Coupons',
  discount: 'Discounts',
  banner: 'Banners',
  review: 'Reviews',
  payment: 'Payments',
  payment_method: 'Payment methods',
  shipping: 'Shipping',
  media: 'Media',
  settings: 'Settings',
  email_notifications: 'Email notifications',
  staff: 'Staff',
  role: 'Roles',
  audit: 'Audit log',
};

const ACTIONS = {
  read: 'View',
  create: 'Create',
  update: 'Edit',
  delete: 'Delete',
  export: 'Export',
  refund: 'Refund',
  moderate: 'Moderate',
  manage: 'Manage',
  upload: 'Upload',
  cancel: 'Cancel',
  note: 'Add notes',
};

// Permissions whose effect is not obvious from "<action> <resource>".
const DESCRIPTIONS = {
  'staff:manage': 'Invite staff, change their role or status, and remove them',
  'role:manage': 'Create, edit and delete roles',
  'audit:read': 'View the audit log of staff actions and security events',
  'order:update': 'Change order status and record cash-on-delivery payments',
  'order:cancel': 'Cancel orders (returns their stock)',
  'order:note': 'Add internal notes to orders',
  'order:refund': 'Issue refunds on orders',
  'payment:read': 'View submitted manual payments and their screenshots',
  'payment:verify': 'Start reviewing and approve manual payments (marks orders paid)',
  'payment:reject': 'Reject manual payments with a reason the customer sees',
  'payment_method:read': 'View payment methods and their receiving accounts',
  'payment_method:create': 'Add manual payment methods',
  'payment_method:update': 'Edit, enable, disable and reorder payment methods',
  'payment_method:delete': 'Delete payment methods that were never used',
  'review:moderate': 'Approve or reject customer reviews',
  'analytics:export': 'Download analytics reports',
  'media:upload': 'Upload images and files',
  'shipping:manage': 'Create and edit shipping zones and methods',
  'settings:update': 'Change store settings',
  'email_notifications:manage': 'Turn optional emails on or off (Super Admin only)',
};

const humanize = (text) => text.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

export const resourceLabel = (resource) => RESOURCES[resource] ?? humanize(resource);

/** "product:update" → { label: "Edit", description: "Edit products" } */
export function describePermission(permission) {
  const [resource, action] = permission.split(':');
  const label = ACTIONS[action] ?? humanize(action);
  return {
    label,
    description: DESCRIPTIONS[permission] ?? `${label} ${resourceLabel(resource).toLowerCase()}`,
  };
}

/** The shared catalogue grouped by resource, in catalogue order. */
export const PERMISSION_GROUPS = (() => {
  const groups = new Map();
  for (const permission of ALL_PERMISSIONS) {
    const resource = permission.split(':')[0];
    if (!groups.has(resource)) groups.set(resource, []);
    groups.get(resource).push(permission);
  }
  return [...groups].map(([resource, permissions]) => ({
    resource,
    label: resourceLabel(resource),
    permissions,
  }));
})();

const AUDIT_LABELS = {
  'staff.invited': 'Staff invited',
  'staff.invite_resent': 'Invitation resent',
  'staff.invite_accepted': 'Invitation accepted',
  'staff.invite_cancelled': 'Invitation cancelled',
  'staff.role_changed': 'Staff role changed',
  'staff.suspended': 'Staff suspended',
  'staff.reactivated': 'Staff reactivated',
  'staff.removed': 'Staff removed',
  'staff.seeded': 'Super Admin created by seed',
  'staff.invite_denied': 'Invitation refused',
  'staff.update_denied': 'Staff change refused',
  'staff.remove_denied': 'Staff removal refused',
  'staff.resend_invite_denied': 'Invitation resend refused',
  'role.created': 'Role created',
  'role.renamed': 'Role renamed',
  'role.description_changed': 'Role description changed',
  'role.permissions_changed': 'Role permissions changed',
  'role.deleted': 'Role deleted',
  'role.create_denied': 'Role creation refused',
  'role.update_denied': 'Role change refused',
  'role.delete_denied': 'Role deletion refused',
  'auth.admin_login': 'Staff signed in',
  'auth.admin_login_failed': 'Staff sign-in failed',
  'auth.logout': 'Staff signed out',
  'auth.account_locked': 'Account locked',
  'auth.refresh_reuse_detected': 'Session token reuse detected',
  'auth.password_changed': 'Password changed',
  'access.admin_denied': 'Admin access refused',
  'access.permission_denied': 'Permission denied',
  'category.created': 'Category created',
  'category.updated': 'Category edited',
  'category.status_changed': 'Category status changed',
  'category.reordered': 'Categories reordered',
  'category.deleted': 'Category deleted',
  'brand.created': 'Brand created',
  'brand.updated': 'Brand edited',
  'brand.status_changed': 'Brand status changed',
  'brand.deleted': 'Brand deleted',
  'product.created': 'Product created',
  'product.updated': 'Product edited',
  'product.published': 'Product published',
  'product.unpublished': 'Product unpublished',
  'product.archived': 'Product archived',
  'product.restored': 'Product restored',
  'product.deleted': 'Product deleted',
  'product.variant_added': 'Variant added',
  'product.variant_updated': 'Variant edited',
  'product.variant_removed': 'Variant removed',
  'product.image_added': 'Product image added',
  'product.image_updated': 'Product image edited',
  'product.images_reordered': 'Product images reordered',
  'product.image_removed': 'Product image removed',
  'inventory.adjusted': 'Stock adjusted',
  'media.uploaded': 'Image uploaded',
  'order.placed': 'Order placed',
  'order.status_changed': 'Order status changed',
  'order.cancelled': 'Order cancelled',
  'order.payment_recorded': 'Payment recorded',
  'order.note_added': 'Order note added',
  'shipping.method_created': 'Shipping method created',
  'shipping.method_updated': 'Shipping method edited',
  'payment.submitted': 'Payment details submitted',
  'payment.resubmitted': 'Payment details resubmitted',
  'payment.withdrawn': 'Payment submission withdrawn',
  'payment.review_started': 'Payment review started',
  'payment.verified': 'Payment verified',
  'payment.rejected': 'Payment rejected',
  'payment.method_created': 'Payment method created',
  'payment.method_updated': 'Payment method edited',
  'payment.method_status_changed': 'Payment method enabled/disabled',
  'payment.method_deleted': 'Payment method deleted',
  'payment.methods_reordered': 'Payment methods reordered',
  'settings.updated': 'Setting changed',
  'courier.connection_verified': 'Steadfast connection checked',
  'courier.submitted': 'Sent to Steadfast',
  'courier.submission_failed': 'Steadfast send failed',
  'courier.bulk_submitted': 'Bulk sent to Steadfast',
  'courier.reconciled': 'Checked with Steadfast',
  'courier.status_updated': 'Courier status updated',
};

export const auditActionLabel = (action) =>
  AUDIT_LABELS[action] ?? humanize(action.replace('.', ': '));

/** Catalogue actions grouped by entity, for the filter select. */
export const AUDIT_ACTION_GROUPS = (() => {
  const groups = new Map();
  for (const action of ALL_AUDIT_ACTIONS) {
    const entity = action.split('.')[0];
    if (!groups.has(entity)) groups.set(entity, []);
    groups.get(entity).push(action);
  }
  const names = {
    staff: 'Staff',
    role: 'Roles',
    auth: 'Authentication',
    access: 'Access',
    category: 'Categories',
    brand: 'Brands',
    product: 'Products',
    inventory: 'Inventory',
    media: 'Media',
    order: 'Orders',
    shipping: 'Shipping',
  };
  return [...groups].map(([entity, actions]) => ({
    label: names[entity] ?? humanize(entity),
    actions,
  }));
})();

/** Audit targets (`AUDIT_TARGET_TYPES`). */
export const AUDIT_TARGET_LABELS = {
  staff: 'Staff member',
  user: 'Customer',
  role: 'Role',
  category: 'Category',
  brand: 'Brand',
  product: 'Product',
  media: 'Image',
  order: 'Order',
  shipping_method: 'Shipping method',
  payment: 'Payment submission',
  payment_method: 'Payment method',
  setting: 'Setting',
};

export const STAFF_STATUS_LABELS = {
  invited: 'Invitation pending',
  active: 'Active',
  suspended: 'Suspended',
};
