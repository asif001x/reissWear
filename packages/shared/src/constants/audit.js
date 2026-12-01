// Audit log catalogue (docs/DATABASE_SCHEMA.md `auditLogs`, docs/API_DOCUMENTATION.md §10).
// The backend refuses to record an action that is not listed here; the admin UI uses the same
// list for its filters. Format: `<entity>.<verb>` (docs/CONVENTIONS.md).

/** Who performed the action. */
export const AUDIT_ACTOR_TYPES = Object.freeze({
  STAFF: 'staff',
  CUSTOMER: 'customer',
  // Seed scripts and jobs: no signed-in person.
  SYSTEM: 'system',
  // Not signed in (e.g. a failed staff sign-in). The target names the account concerned.
  ANONYMOUS: 'anonymous',
});

/** What the action was about. Auth events target the account concerned. */
export const AUDIT_TARGET_TYPES = Object.freeze({
  STAFF: 'staff',
  USER: 'user', // a customer account
  ROLE: 'role',
  // Catalogue (Phase 3)
  CATEGORY: 'category',
  BRAND: 'brand',
  PRODUCT: 'product', // also inventory adjustments, variants and product images
  MEDIA: 'media',
  // Orders & shipping (Phases 6–7)
  ORDER: 'order',
  SHIPPING_METHOD: 'shipping_method',
  // Manual payments (Phase 8)
  PAYMENT: 'payment',
  PAYMENT_METHOD: 'payment_method',
  // Global store settings (one document per group)
  SETTING: 'setting',
});

export const AUDIT_OUTCOMES = Object.freeze({
  SUCCESS: 'success',
  // The attempt failed (e.g. wrong password).
  FAILURE: 'failure',
  // An authorization or business guard refused it (403, last Super Admin, ...).
  DENIED: 'denied',
});

export const AUDIT_ACTIONS = Object.freeze({
  // Staff management (Milestone 2B)
  STAFF_INVITED: 'staff.invited',
  STAFF_INVITE_RESENT: 'staff.invite_resent',
  STAFF_INVITE_ACCEPTED: 'staff.invite_accepted',
  STAFF_INVITE_CANCELLED: 'staff.invite_cancelled',
  STAFF_ROLE_CHANGED: 'staff.role_changed',
  STAFF_SUSPENDED: 'staff.suspended',
  STAFF_REACTIVATED: 'staff.reactivated',
  STAFF_REMOVED: 'staff.removed',
  STAFF_SEEDED: 'staff.seeded',
  STAFF_INVITE_DENIED: 'staff.invite_denied',
  STAFF_UPDATE_DENIED: 'staff.update_denied',
  STAFF_REMOVE_DENIED: 'staff.remove_denied',
  STAFF_RESEND_DENIED: 'staff.resend_invite_denied',
  // Roles (Milestone 2A)
  ROLE_CREATED: 'role.created',
  ROLE_RENAMED: 'role.renamed',
  ROLE_DESCRIPTION_CHANGED: 'role.description_changed',
  ROLE_PERMISSIONS_CHANGED: 'role.permissions_changed',
  ROLE_DELETED: 'role.deleted',
  ROLE_CREATE_DENIED: 'role.create_denied',
  ROLE_UPDATE_DENIED: 'role.update_denied',
  ROLE_DELETE_DENIED: 'role.delete_denied',
  // Authentication & sessions
  AUTH_ADMIN_LOGIN: 'auth.admin_login',
  AUTH_ADMIN_LOGIN_FAILED: 'auth.admin_login_failed',
  AUTH_LOGOUT: 'auth.logout',
  AUTH_ACCOUNT_LOCKED: 'auth.account_locked',
  AUTH_REFRESH_REUSE_DETECTED: 'auth.refresh_reuse_detected',
  AUTH_PASSWORD_CHANGED: 'auth.password_changed',
  // Access control
  ACCESS_ADMIN_DENIED: 'access.admin_denied',
  ACCESS_PERMISSION_DENIED: 'access.permission_denied',
  // Categories (Phase 3)
  CATEGORY_CREATED: 'category.created',
  CATEGORY_UPDATED: 'category.updated',
  CATEGORY_STATUS_CHANGED: 'category.status_changed',
  CATEGORY_REORDERED: 'category.reordered',
  CATEGORY_DELETED: 'category.deleted',
  // Brands
  BRAND_CREATED: 'brand.created',
  BRAND_UPDATED: 'brand.updated',
  BRAND_STATUS_CHANGED: 'brand.status_changed',
  BRAND_DELETED: 'brand.deleted',
  // Products, variants and product images
  PRODUCT_CREATED: 'product.created',
  PRODUCT_UPDATED: 'product.updated',
  PRODUCT_PUBLISHED: 'product.published',
  PRODUCT_UNPUBLISHED: 'product.unpublished',
  PRODUCT_ARCHIVED: 'product.archived',
  PRODUCT_RESTORED: 'product.restored',
  PRODUCT_DELETED: 'product.deleted',
  PRODUCT_VARIANT_ADDED: 'product.variant_added',
  PRODUCT_VARIANT_UPDATED: 'product.variant_updated',
  PRODUCT_VARIANT_REMOVED: 'product.variant_removed',
  PRODUCT_IMAGE_ADDED: 'product.image_added',
  PRODUCT_IMAGE_UPDATED: 'product.image_updated',
  PRODUCT_IMAGES_REORDERED: 'product.images_reordered',
  PRODUCT_IMAGE_REMOVED: 'product.image_removed',
  // Inventory
  INVENTORY_ADJUSTED: 'inventory.adjusted',
  // Media library (category images, brand logos)
  MEDIA_UPLOADED: 'media.uploaded',
  // Orders (Phases 6–7). `order.placed` is the customer's action; the others are staff
  // actions, except a customer cancelling their own order (also `order.cancelled`).
  ORDER_PLACED: 'order.placed',
  ORDER_STATUS_CHANGED: 'order.status_changed',
  // Metadata lists the restocked lines (the inventory restoration).
  ORDER_CANCELLED: 'order.cancelled',
  ORDER_PAYMENT_RECORDED: 'order.payment_recorded',
  ORDER_NOTE_ADDED: 'order.note_added',
  // Shipping methods
  SHIPPING_METHOD_CREATED: 'shipping.method_created',
  SHIPPING_METHOD_UPDATED: 'shipping.method_updated',
  // Manual payments (Phase 8). Metadata never holds screenshots or file contents.
  PAYMENT_SUBMITTED: 'payment.submitted',
  PAYMENT_RESUBMITTED: 'payment.resubmitted',
  PAYMENT_WITHDRAWN: 'payment.withdrawn',
  PAYMENT_REVIEW_STARTED: 'payment.review_started',
  PAYMENT_VERIFIED: 'payment.verified',
  PAYMENT_REJECTED: 'payment.rejected',
  PAYMENT_METHOD_CREATED: 'payment.method_created',
  PAYMENT_METHOD_UPDATED: 'payment.method_updated',
  PAYMENT_METHOD_STATUS_CHANGED: 'payment.method_status_changed',
  PAYMENT_METHOD_DELETED: 'payment.method_deleted',
  PAYMENT_METHODS_REORDERED: 'payment.methods_reordered',
  // Store settings
  SETTINGS_UPDATED: 'settings.updated',
  // Courier (Steadfast). Metadata never holds API keys, secrets or webhook tokens.
  COURIER_CONNECTION_VERIFIED: 'courier.connection_verified',
  COURIER_SUBMITTED: 'courier.submitted',
  COURIER_SUBMISSION_FAILED: 'courier.submission_failed',
  COURIER_BULK_SUBMITTED: 'courier.bulk_submitted',
  COURIER_RECONCILED: 'courier.reconciled',
  COURIER_STATUS_UPDATED: 'courier.status_updated',
});

export const ALL_AUDIT_ACTIONS = Object.freeze(Object.values(AUDIT_ACTIONS));

export const isKnownAuditAction = (value) => ALL_AUDIT_ACTIONS.includes(value);
