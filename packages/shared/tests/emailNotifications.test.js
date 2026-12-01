import { describe, expect, it } from 'vitest';
import {
  ALL_EMAIL_TYPES,
  DEFAULT_EMAIL_NOTIFICATIONS,
  EMAIL_TYPES,
  MANDATORY_EMAIL_TYPES,
  OPTIONAL_EMAIL_NOTIFICATIONS,
  OPTIONAL_EMAIL_NOTIFICATION_FIELDS,
  isMandatoryEmailType,
  notificationFieldOf,
} from '../src/constants/emailNotifications.js';
import { PERMISSIONS as P } from '../src/constants/permissions.js';
import {
  SYSTEM_ROLE_PERMISSIONS,
  SYSTEM_ROLES,
  hasPermission,
  roleMayHold,
} from '../src/constants/roles.js';
import { DEFAULT_SETTINGS, SETTING_KEYS } from '../src/constants/settings.js';
import {
  adminSettingsUpdateBody,
  emailNotificationsSettings,
  emailNotificationsUpdateBody,
} from '../src/schemas/settings.js';

describe('email notification catalogue', () => {
  it('splits every email type into exactly one of optional or mandatory', () => {
    const optional = Object.values(OPTIONAL_EMAIL_NOTIFICATIONS);
    for (const type of ALL_EMAIL_TYPES) {
      expect(optional.includes(type) !== MANDATORY_EMAIL_TYPES.includes(type)).toBe(true);
    }
  });

  it('keeps the security emails mandatory', () => {
    for (const type of [
      EMAIL_TYPES.EMAIL_VERIFICATION,
      EMAIL_TYPES.PASSWORD_RESET,
      EMAIL_TYPES.PASSWORD_RESET_CONFIRMATION,
    ]) {
      expect(isMandatoryEmailType(type)).toBe(true);
      expect(notificationFieldOf(type)).toBeNull();
    }
  });

  it('lists the four optional emails with a switch each, all ON by default', () => {
    expect(OPTIONAL_EMAIL_NOTIFICATION_FIELDS).toEqual([
      'welcome',
      'staffInvitation',
      'orderPlaced',
      'orderDelivered',
    ]);
    expect(notificationFieldOf(EMAIL_TYPES.ORDER_DELIVERED)).toBe('orderDelivered');
    expect(DEFAULT_SETTINGS[SETTING_KEYS.EMAIL_NOTIFICATIONS]).toEqual(DEFAULT_EMAIL_NOTIFICATIONS);
    expect(Object.values(DEFAULT_EMAIL_NOTIFICATIONS).every((on) => on === true)).toBe(true);
    expect(emailNotificationsSettings.parse(DEFAULT_EMAIL_NOTIFICATIONS)).toEqual(
      DEFAULT_EMAIL_NOTIFICATIONS,
    );
  });
});

describe('email notification schemas', () => {
  it('accepts any of the optional switches', () => {
    expect(emailNotificationsUpdateBody.parse({ orderPlaced: false })).toEqual({
      orderPlaced: false,
    });
  });

  it('refuses switches for mandatory emails, unknown fields, non-booleans and empty bodies', () => {
    for (const body of [
      { emailVerification: false },
      { passwordReset: false },
      { passwordResetConfirmation: false },
      { welcome: 'false' },
      { welcome: 0 },
      {},
    ]) {
      expect(emailNotificationsUpdateBody.safeParse(body).success).toBe(false);
    }
  });

  it('cannot be changed through the general settings endpoint', () => {
    expect(
      adminSettingsUpdateBody.safeParse({ emailNotifications: { welcome: false } }).success,
    ).toBe(false);
  });
});

describe('email_notifications:manage', () => {
  it('is reserved for the Super Admin', () => {
    expect(roleMayHold(SYSTEM_ROLES.SUPER_ADMIN, P.EMAIL_NOTIFICATIONS_MANAGE)).toBe(true);
    for (const slug of Object.values(SYSTEM_ROLES).filter((s) => s !== SYSTEM_ROLES.SUPER_ADMIN)) {
      expect(roleMayHold(slug, P.EMAIL_NOTIFICATIONS_MANAGE)).toBe(false);
      expect(SYSTEM_ROLE_PERMISSIONS[slug]).not.toContain(P.EMAIL_NOTIFICATIONS_MANAGE);
    }
    expect(roleMayHold('custom-role', P.EMAIL_NOTIFICATIONS_MANAGE)).toBe(false);
    // Even a role document that lists it does not grant it.
    expect(
      hasPermission(
        { role: SYSTEM_ROLES.ADMIN, permissions: [P.EMAIL_NOTIFICATIONS_MANAGE] },
        P.EMAIL_NOTIFICATIONS_MANAGE,
      ),
    ).toBe(false);
    expect(hasPermission({ role: SYSTEM_ROLES.SUPER_ADMIN }, P.EMAIL_NOTIFICATIONS_MANAGE)).toBe(
      true,
    );
  });
});
