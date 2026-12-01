import mongoose from 'mongoose';
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES } from '@shop/shared/constants/audit';
import { EMAIL_TYPES } from '@shop/shared/constants/emailNotifications';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ACCOUNT_TYPES, SYSTEM_ROLES, hasPermission } from '@shop/shared/constants/roles';
import { logger } from '../../config/logger.js';
import { assertEmailConfigured, sendEmailInBackground } from '../../integrations/email/index.js';
import { staffInviteMessage } from '../../integrations/email/templates/index.js';
import { ApiError } from '../../lib/ApiError.js';
import { escapeRegex } from '../../lib/escapeRegex.js';
import { paginationMeta } from '../../lib/pagination.js';
import { inTransaction } from '../../lib/transaction.js';
import { AUTH_LIMITS, issueLinkToken, link, revokeAllSessions } from '../auth/auth.service.js';
import { AUTH_TOKEN_TYPES, AuthToken } from '../auth/authToken.model.js';
import * as audit from '../audit/audit.service.js';
import { Role } from '../roles/role.model.js';
import { assertCanGrant, getRolesById } from '../roles/roles.service.js';
import { getEmailBranding, isEmailNotificationEnabled } from '../settings/settings.service.js';
import { USER_STATUS, User } from '../users/user.model.js';
import { isEmailInUse } from '../users/users.service.js';

/**
 * Staff management (Phase 2, Milestone 2B). Every function receives `actor`, the authenticated
 * principal whose role and permissions were loaded from the database on this request (ADR-014).
 *
 * Guards (SECURITY.md §3):
 * - nobody changes their own role or status, or removes themselves
 * - only a Super Admin can assign the Super Admin role or manage a Super Admin
 * - a role can only be assigned by someone holding all of its permissions (no escalation), and
 *   staff can only be managed by someone holding all of their current role's permissions
 * - the last active Super Admin cannot be demoted, suspended or removed
 * - a role change, a suspension or a removal revokes every session of that staff member
 *
 * Audit (Milestone 2C): every change writes its audit entry inside the same transaction, so it
 * is committed with the change or not at all. A refusal by one of the guards above is recorded
 * as a `*_denied` entry after the transaction rolled back. `context` is `requestContext(req)`.
 */

// Invited accounts have no password until the invitation is accepted. This is not an argon2
// hash, so it can never verify; staff sign-in also refuses invited accounts before checking.
const NO_PASSWORD_YET = '!invitation-pending';

const STAFF = ACCOUNT_TYPES.STAFF;

const staffNotFound = () =>
  ApiError.notFound(ERROR_CODES.STAFF_NOT_FOUND, 'Staff member not found');
const roleNotFound = () => ApiError.notFound(ERROR_CODES.ROLE_NOT_FOUND, 'Role not found');
const emailInUse = () =>
  ApiError.conflict(ERROR_CODES.EMAIL_IN_USE, 'This email address is already used by an account', {
    fields: ['email'],
  });
const selfAction = (message) => ApiError.forbidden(ERROR_CODES.SELF_ACTION_FORBIDDEN, message);
const stateConflict = (message) => ApiError.conflict(ERROR_CODES.STAFF_STATE_CONFLICT, message);
const escalation = (message, missing = []) =>
  new ApiError(
    403,
    ERROR_CODES.ESCALATION_FORBIDDEN,
    message,
    missing.length
      ? missing.map((permission) => ({ path: 'role.permissions', message: permission }))
      : undefined,
  );

const toRoleInfo = (role) =>
  role && {
    id: role._id.toString(),
    slug: role.slug,
    name: role.name,
    permissions: role.permissions,
  };

/** The only staff shape returned by the admin API. */
const toPublicStaff = (user, role, invite) => ({
  id: user._id.toString(),
  name: user.name,
  email: user.email,
  status: user.status,
  role: role ? { id: role.id, name: role.name, slug: role.slug } : null,
  lastLoginAt: user.lastLoginAt ?? null,
  invitation:
    user.status === USER_STATUS.INVITED
      ? {
          expiresAt: invite?.expiresAt ?? null,
          expired: !invite || invite.expiresAt <= new Date(),
        }
      : null,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

const roleRef = (role) => (role ? { id: role.id, slug: role.slug, name: role.name } : null);
const staffTarget = (id) => ({ targetType: AUDIT_TARGET_TYPES.STAFF, targetId: id });
const inviteHours = () => AUTH_LIMITS.STAFF_INVITE_TTL_MS / 3_600_000;

/** Runs `fn`; a guard refusal is audited as `action` (outcome `denied`) and rethrown. */
async function auditDenials(entry, fn) {
  try {
    return await fn();
  } catch (err) {
    await audit.recordDenial(err, entry);
    throw err;
  }
}

async function findStaff(staffId, session = null) {
  // Customer ids and removed staff are "not found": this API never reveals other accounts.
  const user = await User.findOne({ _id: staffId, accountType: STAFF, deletedAt: null }, null, {
    session,
  });
  if (!user) throw staffNotFound();
  return user;
}

async function loadRole(roleId, session = null) {
  if (!roleId) return null;
  return toRoleInfo(
    await Role.findById(roleId, { slug: 1, name: 1, permissions: 1 }, { session }).lean(),
  );
}

/** Latest unused invitation token per user: `{ [userId]: { expiresAt } }`. */
async function pendingInvites(userIds) {
  if (!userIds.length) return {};
  const tokens = await AuthToken.find(
    { user: mongoose.trusted({ $in: userIds }), type: AUTH_TOKEN_TYPES.STAFF_INVITE, usedAt: null },
    { user: 1, expiresAt: 1 },
  )
    .sort({ expiresAt: 1 })
    .lean();
  // Sorted ascending, so the latest expiry per user wins.
  return Object.fromEntries(tokens.map((t) => [t.user.toString(), { expiresAt: t.expiresAt }]));
}

/** Staff may only manage someone whose current role they could have assigned themselves. */
function assertCanManage(actor, role) {
  if (!role) return; // role deleted out from under them: anyone with staff:manage can fix it
  if (role.slug === SYSTEM_ROLES.SUPER_ADMIN && actor.role !== SYSTEM_ROLES.SUPER_ADMIN) {
    throw escalation('Only a Super Admin can manage a Super Admin');
  }
  const missing = role.permissions.filter((p) => !hasPermission(actor, p));
  if (missing.length) {
    throw escalation('You cannot manage staff who have permissions you do not have', missing);
  }
}

function assertCanAssign(actor, role) {
  if (role.slug === SYSTEM_ROLES.SUPER_ADMIN && actor.role !== SYSTEM_ROLES.SUPER_ADMIN) {
    throw escalation('Only a Super Admin can assign the Super Admin role');
  }
  assertCanGrant(actor, role.permissions);
}

/**
 * Refuses to leave the store without an active Super Admin. Runs inside the caller's
 * transaction. Writing to the Super Admin role document first makes concurrent changes to the
 * set of Super Admins conflict (one transaction retries and then sees the other's result)
 * instead of both passing the count check (write skew), e.g. two Super Admins suspending each
 * other at the same moment.
 */
async function assertNotLastSuperAdmin(target, superAdminRoleId, session) {
  await Role.updateOne(
    { _id: superAdminRoleId },
    { $set: { updatedAt: new Date() } },
    { session, timestamps: false },
  );
  const others = await User.countDocuments(
    {
      accountType: STAFF,
      role: superAdminRoleId,
      status: USER_STATUS.ACTIVE,
      deletedAt: null,
      _id: mongoose.trusted({ $ne: target._id }),
    },
    { session },
  );
  if (others === 0) {
    throw ApiError.conflict(
      ERROR_CODES.LAST_SUPER_ADMIN,
      'The last active Super Admin cannot be demoted, suspended or removed',
    );
  }
}

/** Newest first. Filters: status, roleId, q (name or email contains, case-insensitive). */
export async function listStaff({ page, limit, status, roleId, q }) {
  const filter = { accountType: STAFF, deletedAt: null };
  if (status) filter.status = status;
  if (roleId) filter.role = roleId;
  if (q) {
    const pattern = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: pattern }, { email: pattern }];
  }
  const [users, total] = await Promise.all([
    User.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    User.countDocuments(filter),
  ]);
  const [roles, invites] = await Promise.all([
    getRolesById([...new Set(users.map((u) => u.role?.toString()).filter(Boolean))]),
    pendingInvites(users.filter((u) => u.status === USER_STATUS.INVITED).map((u) => u._id)),
  ]);
  return {
    staff: users.map((u) => toPublicStaff(u, roles[u.role?.toString()], invites[u._id.toString()])),
    meta: paginationMeta({ page, limit, total }),
  };
}

export async function getStaff(staffId) {
  const user = await findStaff(staffId);
  const invites = await pendingInvites([user._id]);
  return toPublicStaff(user, await loadRole(user.role), invites[user.id]);
}

function sendInvitation(user, role, token) {
  sendEmailInBackground(EMAIL_TYPES.STAFF_INVITATION, async () => ({
    to: user.email,
    ...staffInviteMessage({
      brand: await getEmailBranding(),
      name: user.name,
      roleName: role.name,
      url: link('/admin/accept-invite', token),
      expiresInMs: AUTH_LIMITS.STAFF_INVITE_TTL_MS,
    }),
  }));
}

/**
 * The invitation email is the only way the link reaches the new staff member, so while the
 * Super Admin has switched staff invitation emails off, inviting (and resending) is refused
 * instead of creating an invitation nobody can accept.
 */
async function assertInvitationEmailsOn() {
  if (await isEmailNotificationEnabled('staffInvitation')) return;
  throw ApiError.conflict(
    ERROR_CODES.EMAIL_NOTIFICATION_DISABLED,
    'Staff invitation emails are turned off (Settings → Email notifications). The Super Admin must turn them on before staff can be invited.',
  );
}

/**
 * Creates a pending staff account and emails a single-use, 72-hour link to set the password.
 * An email used by any account (customer, staff, removed staff) is refused with EMAIL_IN_USE:
 * a customer account is never converted into staff (D4).
 */
export function inviteStaff(actor, { name, email, roleId }, context = null) {
  const denied = {
    action: AUDIT_ACTIONS.STAFF_INVITE_DENIED,
    actor,
    metadata: { email, roleId },
    context,
  };
  return auditDenials(denied, async () => {
    assertEmailConfigured();
    await assertInvitationEmailsOn();
    const role = await loadRole(roleId);
    if (!role) throw roleNotFound();
    assertCanAssign(actor, role);
    if (await isEmailInUse(email)) throw emailInUse();

    let created;
    try {
      created = await inTransaction(async (session) => {
        const [user] = await User.create(
          [
            {
              name,
              email,
              passwordHash: NO_PASSWORD_YET,
              accountType: STAFF,
              role: role.id,
              status: USER_STATUS.INVITED,
            },
          ],
          { session },
        );
        const token = await issueLinkToken(
          user._id,
          AUTH_TOKEN_TYPES.STAFF_INVITE,
          AUTH_LIMITS.STAFF_INVITE_TTL_MS,
          session,
        );
        await audit.record(
          {
            action: AUDIT_ACTIONS.STAFF_INVITED,
            actor,
            ...staffTarget(user._id),
            metadata: { email, role: roleRef(role), expiresInHours: inviteHours() },
            context,
          },
          { session },
        );
        return { user, token };
      });
    } catch (err) {
      // Lost a race with another account taking the same email (the unique index decides).
      if (err?.code === 11000 && err.keyPattern?.email) throw emailInUse();
      throw err;
    }
    sendInvitation(created.user, role, created.token);
    logger.info(
      { event: 'staff.invited', actorId: actor.id, userId: created.user.id, roleId: role.id },
      'Staff member invited',
    );
    const expiresAt = new Date(Date.now() + AUTH_LIMITS.STAFF_INVITE_TTL_MS);
    return toPublicStaff(created.user, role, { expiresAt });
  });
}

/** A new link for a pending invitation; earlier links stop working. */
export function resendInvite(actor, staffId, context = null) {
  const denied = {
    action: AUDIT_ACTIONS.STAFF_RESEND_DENIED,
    actor,
    ...staffTarget(staffId),
    context,
  };
  return auditDenials(denied, async () => {
    assertEmailConfigured();
    await assertInvitationEmailsOn();
    const user = await findStaff(staffId);
    if (user.status !== USER_STATUS.INVITED) {
      throw stateConflict('This staff member has already accepted their invitation');
    }
    const role = await loadRole(user.role);
    if (!role) throw roleNotFound();
    assertCanManage(actor, role);
    const token = await inTransaction(async (session) => {
      const issued = await issueLinkToken(
        user._id,
        AUTH_TOKEN_TYPES.STAFF_INVITE,
        AUTH_LIMITS.STAFF_INVITE_TTL_MS,
        session,
      );
      await audit.record(
        {
          action: AUDIT_ACTIONS.STAFF_INVITE_RESENT,
          actor,
          ...staffTarget(user._id),
          metadata: { email: user.email, role: roleRef(role), expiresInHours: inviteHours() },
          context,
        },
        { session },
      );
      return issued;
    });
    sendInvitation(user, role, token);
    logger.info(
      { event: 'staff.invite_resent', actorId: actor.id, userId: user.id },
      'Staff invitation resent',
    );
    const expiresAt = new Date(Date.now() + AUTH_LIMITS.STAFF_INVITE_TTL_MS);
    return toPublicStaff(user, role, { expiresAt });
  });
}

/**
 * Role change and/or suspend / reactivate. Unchanged values are ignored. Runs in one
 * transaction, so the guards see the same data the write changes.
 */
export async function updateStaff(actor, staffId, changes, context = null) {
  const denied = {
    action: AUDIT_ACTIONS.STAFF_UPDATE_DENIED,
    actor,
    ...staffTarget(staffId),
    metadata: { requested: changes },
    context,
  };
  const { user, role, events } = await auditDenials(denied, () =>
    inTransaction(async (session) => {
      const target = await findStaff(staffId, session);
      if (target.id === actor.id) throw selfAction('You cannot change your own role or status');
      const currentRole = await loadRole(target.role, session);
      assertCanManage(actor, currentRole);

      const set = {};
      const changed = [];
      let nextRole = currentRole;
      if (changes.roleId !== undefined && changes.roleId !== target.role?.toString()) {
        nextRole = await loadRole(changes.roleId, session);
        if (!nextRole) throw roleNotFound();
        assertCanAssign(actor, nextRole);
        set.role = nextRole.id;
        changed.push(AUDIT_ACTIONS.STAFF_ROLE_CHANGED);
      }
      if (changes.status !== undefined && changes.status !== target.status) {
        if (target.status === USER_STATUS.INVITED) {
          throw stateConflict(
            'A pending invitation cannot be suspended or activated. Cancel it instead.',
          );
        }
        set.status = changes.status;
        changed.push(
          changes.status === USER_STATUS.SUSPENDED
            ? AUDIT_ACTIONS.STAFF_SUSPENDED
            : AUDIT_ACTIONS.STAFF_REACTIVATED,
        );
      }
      if (!changed.length) return { user: target, role: currentRole, events: [] };

      const losesAccess = Boolean(set.role) || set.status === USER_STATUS.SUSPENDED;
      if (
        losesAccess &&
        currentRole?.slug === SYSTEM_ROLES.SUPER_ADMIN &&
        target.status === USER_STATUS.ACTIVE
      ) {
        await assertNotLastSuperAdmin(target, currentRole.id, session);
      }
      const updated = await User.findOneAndUpdate(
        { _id: target._id },
        { $set: set },
        { session, returnDocument: 'after' },
      );
      // New role or suspended: sign them out everywhere, so nothing from before carries over.
      const revokedSessions = losesAccess
        ? (await revokeAllSessions(target._id, { session })).modifiedCount
        : 0;
      for (const action of changed) {
        const metadata =
          action === AUDIT_ACTIONS.STAFF_ROLE_CHANGED
            ? { before: { role: roleRef(currentRole) }, after: { role: roleRef(nextRole) } }
            : { before: { status: target.status }, after: { status: set.status } };
        await audit.record(
          {
            action,
            actor,
            ...staffTarget(target._id),
            metadata: { ...metadata, email: target.email, revokedSessions },
            context,
          },
          { session },
        );
      }
      return { user: updated, role: nextRole, events: changed };
    }),
  );
  for (const event of events) {
    logger.info({ event, actorId: actor.id, userId: user.id }, 'Staff member updated');
  }
  const invites = user.status === USER_STATUS.INVITED ? await pendingInvites([user._id]) : {};
  return toPublicStaff(user, role, invites[user.id]);
}

/**
 * Active or suspended staff are soft-deleted (status `deleted`, `deletedAt`; the account and
 * its history stay, every session is revoked). A pending invitation was never activated, so
 * removing it cancels the invitation: the account and its links are deleted and the email can
 * be invited again.
 */
export async function removeStaff(actor, staffId, context = null) {
  const denied = {
    action: AUDIT_ACTIONS.STAFF_REMOVE_DENIED,
    actor,
    ...staffTarget(staffId),
    context,
  };
  const event = await auditDenials(denied, () =>
    inTransaction(async (session) => {
      const target = await findStaff(staffId, session);
      if (target.id === actor.id) throw selfAction('You cannot remove your own account');
      const role = await loadRole(target.role, session);
      assertCanManage(actor, role);

      const details = { email: target.email, role: roleRef(role) };
      if (target.status === USER_STATUS.INVITED) {
        await AuthToken.deleteMany({ user: target._id }, { session });
        await User.deleteOne({ _id: target._id }, { session });
        await audit.record(
          {
            action: AUDIT_ACTIONS.STAFF_INVITE_CANCELLED,
            actor,
            ...staffTarget(target._id),
            metadata: details,
            context,
          },
          { session },
        );
        return AUDIT_ACTIONS.STAFF_INVITE_CANCELLED;
      }
      if (role?.slug === SYSTEM_ROLES.SUPER_ADMIN && target.status === USER_STATUS.ACTIVE) {
        await assertNotLastSuperAdmin(target, role.id, session);
      }
      const now = new Date();
      await User.updateOne(
        { _id: target._id },
        { $set: { status: USER_STATUS.DELETED, deletedAt: now } },
        { session },
      );
      const revoked = await revokeAllSessions(target._id, { session, now });
      await AuthToken.deleteMany({ user: target._id, usedAt: null }, { session });
      await audit.record(
        {
          action: AUDIT_ACTIONS.STAFF_REMOVED,
          actor,
          ...staffTarget(target._id),
          metadata: {
            ...details,
            before: { status: target.status },
            revokedSessions: revoked.modifiedCount,
          },
          context,
        },
        { session },
      );
      return AUDIT_ACTIONS.STAFF_REMOVED;
    }),
  );
  logger.info({ event, actorId: actor.id, userId: staffId }, 'Staff member removed');
}
