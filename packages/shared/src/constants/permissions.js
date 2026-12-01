// Permission catalogue (docs/API_DOCUMENTATION.md §11). Format: `<resource>:<action>`.
// The API is the only enforcement point; the frontend uses these to hide UI it can't use.

export const PERMISSIONS = Object.freeze({
  DASHBOARD_READ: 'dashboard:read',
  ANALYTICS_READ: 'analytics:read',
  ANALYTICS_EXPORT: 'analytics:export',
  PRODUCT_READ: 'product:read',
  PRODUCT_CREATE: 'product:create',
  PRODUCT_UPDATE: 'product:update',
  PRODUCT_DELETE: 'product:delete',
  CATEGORY_READ: 'category:read',
  CATEGORY_CREATE: 'category:create',
  CATEGORY_UPDATE: 'category:update',
  CATEGORY_DELETE: 'category:delete',
  BRAND_READ: 'brand:read',
  BRAND_CREATE: 'brand:create',
  BRAND_UPDATE: 'brand:update',
  BRAND_DELETE: 'brand:delete',
  INVENTORY_READ: 'inventory:read',
  INVENTORY_UPDATE: 'inventory:update',
  ORDER_READ: 'order:read',
  // Status changes and recording a cash-on-delivery payment.
  ORDER_UPDATE: 'order:update',
  // Cancelling an order (restocks it). Separate so it can be withheld from roles that may
  // otherwise work on orders.
  ORDER_CANCEL: 'order:cancel',
  // Internal staff notes on an order (never shown to customers).
  ORDER_NOTE: 'order:note',
  ORDER_REFUND: 'order:refund',
  CUSTOMER_READ: 'customer:read',
  CUSTOMER_UPDATE: 'customer:update',
  COUPON_READ: 'coupon:read',
  COUPON_CREATE: 'coupon:create',
  COUPON_UPDATE: 'coupon:update',
  COUPON_DELETE: 'coupon:delete',
  DISCOUNT_READ: 'discount:read',
  DISCOUNT_CREATE: 'discount:create',
  DISCOUNT_UPDATE: 'discount:update',
  DISCOUNT_DELETE: 'discount:delete',
  BANNER_READ: 'banner:read',
  BANNER_CREATE: 'banner:create',
  BANNER_UPDATE: 'banner:update',
  BANNER_DELETE: 'banner:delete',
  REVIEW_READ: 'review:read',
  REVIEW_MODERATE: 'review:moderate',
  REVIEW_DELETE: 'review:delete',
  // Manual payment submissions (Phase 8): read, approve (verify) and reject.
  PAYMENT_READ: 'payment:read',
  PAYMENT_VERIFY: 'payment:verify',
  PAYMENT_REJECT: 'payment:reject',
  // Payment method configuration (receiving accounts, instructions, availability).
  PAYMENT_METHOD_READ: 'payment_method:read',
  PAYMENT_METHOD_CREATE: 'payment_method:create',
  PAYMENT_METHOD_UPDATE: 'payment_method:update',
  PAYMENT_METHOD_DELETE: 'payment_method:delete',
  SHIPPING_READ: 'shipping:read',
  SHIPPING_MANAGE: 'shipping:manage',
  MEDIA_UPLOAD: 'media:upload',
  SETTINGS_READ: 'settings:read',
  SETTINGS_UPDATE: 'settings:update',
  // Turning optional emails (welcome, staff invitation, order emails) on or off. Reserved for
  // the Super Admin (roles.js RESERVED_PERMISSIONS).
  EMAIL_NOTIFICATIONS_MANAGE: 'email_notifications:manage',
  STAFF_MANAGE: 'staff:manage',
  ROLE_READ: 'role:read',
  ROLE_MANAGE: 'role:manage',
  AUDIT_READ: 'audit:read',
});

export const ALL_PERMISSIONS = Object.freeze(Object.values(PERMISSIONS));

export const isKnownPermission = (value) => ALL_PERMISSIONS.includes(value);
