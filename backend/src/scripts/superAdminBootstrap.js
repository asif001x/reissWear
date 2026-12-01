import { z } from 'zod';
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES } from '@shop/shared/constants/audit';
import { ACCOUNT_TYPES, SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { personName } from '@shop/shared/schemas/auth';
import { email, password } from '@shop/shared/schemas/common';
import { hashPassword } from '../lib/password.js';
import { inTransaction } from '../lib/transaction.js';
import * as audit from '../modules/audit/audit.service.js';
import { getSystemRoleId } from '../modules/roles/roles.service.js';
import { User } from '../modules/users/user.model.js';
import { createStaffAccount } from '../modules/users/users.service.js';
import { maskEmail } from './seedDatabase.js';

/**
 * First Super Admin bootstrap (`npm run admin:bootstrap -w backend`, see create-super-admin.js
 * for the terminal and database checks). Only for an installation that has no Super Admin yet:
 * - creates an ACTIVE STAFF account (never a customer) through `createStaffAccount`, with the
 *   shared argon2id hash, holding the existing `super_admin` system role;
 * - refuses when any Super Admin exists (active, invited or suspended): further staff are
 *   invited from /admin/staff, through RBAC;
 * - refuses when any account already uses the email (a customer is never promoted, a staff
 *   account is never overwritten or elevated);
 * - changes nothing else (no roles, settings or other seed data).
 * Messages never contain the password.
 */

/** A refusal the operator must act on. The message never contains a credential value. */
export class BootstrapError extends Error {
  name = 'BootstrapError';
}

const inputSchema = z
  .object({ name: personName, email, password, confirmPassword: z.string().max(128) })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'The passwords do not match',
  });

/**
 * Validates what the operator typed with the same rules as registration (name length, email
 * format, password policy incl. the common-password list). Errors name the field, never the
 * value.
 * @returns {{ name: string, email: string, password: string }}
 */
export function parseBootstrapInput(input) {
  const result = inputSchema.safeParse(input);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new BootstrapError(`Invalid input: ${issues.join('; ')}. Nothing was changed.`);
  }
  const { name, email: address, password: secret } = result.data;
  return { name, email: address, password: secret };
}

/** Any non-deleted staff account holding the Super Admin role, whatever its status. */
const superAdminExists = (roleId, session = null) =>
  User.exists({ accountType: ACCOUNT_TYPES.STAFF, role: roleId, deletedAt: null }).session(session);

/**
 * Checks every precondition, then creates the account and its `staff.seeded` audit entry
 * (system actor) in one transaction. The checks run again inside the transaction.
 * @param {{ name: string, email: string, password: string }} input from parseBootstrapInput
 * @returns {Promise<{ id: string, email: string }>} the new account (email masked)
 */
export async function bootstrapSuperAdmin({ name, email: address, password: secret }) {
  const roleId = await getSystemRoleId(SYSTEM_ROLES.SUPER_ADMIN);
  if (!roleId) {
    throw new BootstrapError(
      'The super_admin system role does not exist in this database. Create the system roles ' +
        'first (npm run seed -w backend). Nothing was changed.',
    );
  }
  const refuseIfTaken = async (session = null) => {
    if (await superAdminExists(roleId, session)) {
      throw new BootstrapError(
        'A Super Admin already exists. This tool only creates the first one; invite further ' +
          'staff from /admin/staff. Nothing was changed.',
      );
    }
    const holder = await User.findOne({ email: address }, { accountType: 1, deletedAt: 1 })
      .session(session)
      .lean();
    if (holder) {
      const kind =
        holder.accountType === ACCOUNT_TYPES.STAFF ? 'a staff account' : 'a customer account';
      throw new BootstrapError(
        `This email already belongs to ${kind}${holder.deletedAt ? ' (deleted)' : ''}. ` +
          'Existing accounts are never converted or elevated; use another email. Nothing was changed.',
      );
    }
  };

  await refuseIfTaken();
  const passwordHash = await hashPassword(secret);
  const created = await inTransaction(async (session) => {
    await refuseIfTaken(session);
    const account = await createStaffAccount(
      { name, email: address, passwordHash, roleId },
      { session },
    );
    await audit.record(
      {
        action: AUDIT_ACTIONS.STAFF_SEEDED,
        targetType: AUDIT_TARGET_TYPES.STAFF,
        targetId: account.id,
        metadata: {
          email: account.email,
          role: { id: roleId, slug: SYSTEM_ROLES.SUPER_ADMIN },
          via: 'bootstrap_script',
        },
      },
      { session },
    );
    return account;
  });
  return { id: created.id, email: maskEmail(created.email) };
}
