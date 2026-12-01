import { z } from 'zod';
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES } from '@shop/shared/constants/audit';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { personName } from '@shop/shared/schemas/auth';
import { email, password } from '@shop/shared/schemas/common';
import { hashPassword } from '../lib/password.js';
import { inTransaction } from '../lib/transaction.js';
import * as audit from '../modules/audit/audit.service.js';
import { seedPaymentMethods } from '../modules/payments/paymentMethods.service.js';
import { getSystemRoleId, seedSystemRoles } from '../modules/roles/roles.service.js';
import { ensureDefaultSettings } from '../modules/settings/settings.service.js';
import {
  createStaffAccount,
  hasActiveStaffWithRole,
  isEmailInUse,
} from '../modules/users/users.service.js';

/** A seed problem the operator must fix. The message never contains a credential value. */
export class SeedError extends Error {
  name = 'SeedError';
}

const superAdminSchema = z.object({
  SEED_SUPER_ADMIN_EMAIL: email,
  SEED_SUPER_ADMIN_PASSWORD: password,
  SEED_SUPER_ADMIN_NAME: personName.default('Super Admin'),
});

/**
 * Validates the seed variables with the same rules as registration (email format, password
 * policy incl. common-password list, name length). Returns null when neither email nor
 * password is set. Error messages name the variable, never its value.
 * @param {{ SEED_SUPER_ADMIN_EMAIL?: string, SEED_SUPER_ADMIN_PASSWORD?: string,
 *   SEED_SUPER_ADMIN_NAME?: string }} source validated env (config/env.js)
 * @returns {{ email: string, password: string, name: string } | null}
 */
export function parseSuperAdminConfig(source) {
  const { SEED_SUPER_ADMIN_EMAIL, SEED_SUPER_ADMIN_PASSWORD, SEED_SUPER_ADMIN_NAME } = source;
  if (!SEED_SUPER_ADMIN_EMAIL && !SEED_SUPER_ADMIN_PASSWORD) return null;
  const result = superAdminSchema.safeParse({
    SEED_SUPER_ADMIN_EMAIL,
    SEED_SUPER_ADMIN_PASSWORD,
    SEED_SUPER_ADMIN_NAME: SEED_SUPER_ADMIN_NAME || undefined,
  });
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new SeedError(`Invalid seed configuration: ${issues.join('; ')}`);
  }
  const data = result.data;
  return {
    email: data.SEED_SUPER_ADMIN_EMAIL,
    password: data.SEED_SUPER_ADMIN_PASSWORD,
    name: data.SEED_SUPER_ADMIN_NAME,
  };
}

/** "admin@example.com" → "a***@example.com" for operator output. */
export const maskEmail = (value) => value.replace(/^(.).*(@.*)$/, '$1***$2');

/**
 * Idempotent seed (DATABASE_SCHEMA §7.6).
 * 1. Upserts the five system roles from @shop/shared, and inserts the default payment methods
 *    that are missing (Phase 8: cash on delivery active; bKash, Nagad and SSLCommerz-manual
 *    inactive and without account numbers until an admin configures them). Existing payment
 *    methods are never changed.
 * 2. Creates a super admin only if no **active** staff account holds `super_admin`. The email
 *    must not belong to any existing account (customers are never converted, D4). The
 *    password is hashed with the shared argon2id settings.
 * @param {{ superAdmin: ReturnType<typeof parseSuperAdminConfig> }} options
 * @returns {Promise<{ roles: { created: string[], existing: string[] },
 *   superAdmin: { status: 'created', email: string } | { status: 'exists' } }>}
 */
export async function runSeed({ superAdmin }) {
  const roles = await seedSystemRoles();
  const paymentMethods = await seedPaymentMethods();
  // Missing settings groups only (email verification OFF); saved settings are never reset.
  await ensureDefaultSettings();
  const superAdminRoleId = await getSystemRoleId(SYSTEM_ROLES.SUPER_ADMIN);

  if (await hasActiveStaffWithRole(superAdminRoleId)) {
    return { roles, paymentMethods, superAdmin: { status: 'exists' } };
  }
  if (!superAdmin) {
    throw new SeedError(
      'No active super admin exists (system roles were seeded). On a local database, create ' +
        'one interactively: npm run admin:bootstrap -w backend -- --confirm-local-db=<database>. ' +
        'Or set SEED_SUPER_ADMIN_EMAIL and SEED_SUPER_ADMIN_PASSWORD and run the seed again.',
    );
  }
  if (await isEmailInUse(superAdmin.email)) {
    throw new SeedError(
      'SEED_SUPER_ADMIN_EMAIL already belongs to an account. Existing accounts are never ' +
        'converted into staff; use a different email.',
    );
  }
  const passwordHash = await hashPassword(superAdmin.password);
  // The account and its `staff.seeded` audit entry (actor: system) are committed together.
  const created = await inTransaction(async (session) => {
    const account = await createStaffAccount(
      { name: superAdmin.name, email: superAdmin.email, passwordHash, roleId: superAdminRoleId },
      { session },
    );
    await audit.record(
      {
        action: AUDIT_ACTIONS.STAFF_SEEDED,
        targetType: AUDIT_TARGET_TYPES.STAFF,
        targetId: account.id,
        metadata: {
          email: account.email,
          role: { id: superAdminRoleId, slug: SYSTEM_ROLES.SUPER_ADMIN },
        },
      },
      { session },
    );
    return account;
  });
  return {
    roles,
    paymentMethods,
    superAdmin: { status: 'created', email: maskEmail(created.email) },
  };
}
