// Transactional email types (docs/ARCHITECTURE.md §7, ADR-023). Security emails are always
// sent; the optional ones can be switched off by the Super Admin (settings group
// `email_notifications`, schemas/settings.js). The API enforces both; the SPA only shows them.

export const EMAIL_TYPES = Object.freeze({
  WELCOME: 'welcome',
  EMAIL_VERIFICATION: 'email_verification',
  PASSWORD_RESET: 'password_reset',
  PASSWORD_RESET_CONFIRMATION: 'password_reset_confirmation',
  // Sent instead of a verification email when someone registers with an existing address.
  ACCOUNT_EXISTS: 'account_exists',
  STAFF_INVITATION: 'staff_invitation',
  ORDER_PLACED: 'order_placed',
  ORDER_DELIVERED: 'order_delivered',
});

export const ALL_EMAIL_TYPES = Object.freeze(Object.values(EMAIL_TYPES));

/**
 * Emails that can be switched off, keyed by their field in the `email_notifications` setting.
 * Order matters: it is the order the admin page lists them in.
 */
export const OPTIONAL_EMAIL_NOTIFICATIONS = Object.freeze({
  welcome: EMAIL_TYPES.WELCOME,
  staffInvitation: EMAIL_TYPES.STAFF_INVITATION,
  orderPlaced: EMAIL_TYPES.ORDER_PLACED,
  orderDelivered: EMAIL_TYPES.ORDER_DELIVERED,
});

export const OPTIONAL_EMAIL_NOTIFICATION_FIELDS = Object.freeze(
  Object.keys(OPTIONAL_EMAIL_NOTIFICATIONS),
);

/** Security emails: always sent, whatever the settings say. There is no switch for them. */
export const MANDATORY_EMAIL_TYPES = Object.freeze([
  EMAIL_TYPES.EMAIL_VERIFICATION,
  EMAIL_TYPES.PASSWORD_RESET,
  EMAIL_TYPES.PASSWORD_RESET_CONFIRMATION,
  EMAIL_TYPES.ACCOUNT_EXISTS,
]);

export const isMandatoryEmailType = (type) => MANDATORY_EMAIL_TYPES.includes(type);

/** The setting field that controls an optional email type (null for a mandatory one). */
export const notificationFieldOf = (type) =>
  OPTIONAL_EMAIL_NOTIFICATION_FIELDS.find(
    (field) => OPTIONAL_EMAIL_NOTIFICATIONS[field] === type,
  ) ?? null;

/** Every optional email is ON until the Super Admin turns it off. */
export const DEFAULT_EMAIL_NOTIFICATIONS = Object.freeze(
  Object.fromEntries(OPTIONAL_EMAIL_NOTIFICATION_FIELDS.map((field) => [field, true])),
);
