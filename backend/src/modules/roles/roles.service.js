import mongoose from 'mongoose';
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES } from '@shop/shared/constants/audit';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ALL_PERMISSIONS } from '@shop/shared/constants/permissions';
import {
  SYSTEM_ROLE_PERMISSIONS,
  SYSTEM_ROLES,
  hasPermission,
  roleMayHold,
} from '@shop/shared/constants/roles';
import { toRoleSlug } from '@shop/shared/schemas/roles';
import { ApiError } from '../../lib/ApiError.js';
import { paginationMeta } from '../../lib/pagination.js';
import { inTransaction } from '../../lib/transaction.js';
import * as audit from '../audit/audit.service.js';
import { countStaffByRole, countStaffWithRole } from '../users/users.service.js';
import { Role } from './role.model.js';

/** Display names for the seeded system roles; their permissions come from @shop/shared. */
export const SYSTEM_ROLE_DETAILS = Object.freeze({
  [SYSTEM_ROLES.SUPER_ADMIN]: {
    name: 'Super Admin',
    description: 'Full access, including staff and roles. Cannot be edited.',
  },
  [SYSTEM_ROLES.ADMIN]: {
    name: 'Admin',
    description: 'Everything except managing staff and roles.',
  },
  [SYSTEM_ROLES.CATALOG_MANAGER]: {
    name: 'Catalog Manager',
    description: 'Products, categories, brands, inventory, banners, discounts and media.',
  },
  [SYSTEM_ROLES.ORDER_MANAGER]: {
    name: 'Order Manager',
    description: 'Orders and refunds, with read access to customers, payments and shipping.',
  },
  [SYSTEM_ROLES.SUPPORT]: {
    name: 'Support',
    description: 'Order lookup and internal notes, customer lookup and review moderation.',
  },
});

// A custom role may never take a system slug: `hasPermission` treats the `super_admin` slug as
// "every permission", so a custom role with that slug would be a privilege escalation.
const SYSTEM_SLUGS = new Set(Object.values(SYSTEM_ROLES));

const roleNotFound = () => ApiError.notFound(ERROR_CODES.ROLE_NOT_FOUND, 'Role not found');
const protectedRole = (message) => ApiError.forbidden(ERROR_CODES.SYSTEM_ROLE_PROTECTED, message);

/** The only role shape returned to clients. */
export const toPublicRole = (role, staffCount = 0) => ({
  id: role._id.toString(),
  name: role.name,
  slug: role.slug,
  description: role.description ?? '',
  permissions: [...role.permissions],
  isSystem: Boolean(role.isSystem),
  // What the API accepts, so the admin UI can disable controls (the API still enforces it).
  editable: role.slug !== SYSTEM_ROLES.SUPER_ADMIN,
  deletable: !role.isSystem,
  staffCount,
  createdAt: role.createdAt,
  updatedAt: role.updatedAt,
});

/**
 * Staff cannot grant a permission they do not hold (SECURITY.md §3). `actor` is the
 * authenticated principal, whose role and permissions were loaded from the database.
 */
export function assertCanGrant(actor, permissions) {
  const missing = permissions.filter((p) => !hasPermission(actor, p));
  if (missing.length) {
    throw new ApiError(
      403,
      ERROR_CODES.ESCALATION_FORBIDDEN,
      'You cannot grant permissions that you do not have',
      missing.map((permission) => ({ path: 'body.permissions', message: permission })),
    );
  }
}

/**
 * Reserved permissions (`RESERVED_PERMISSIONS`, e.g. `settings:update`) can only be on the
 * roles they are reserved for: 403 PERMISSION_RESERVED for any other role, even when the actor
 * is a Super Admin.
 */
export function assertRoleMayHold(roleSlug, permissions) {
  const reserved = permissions.filter((p) => !roleMayHold(roleSlug, p));
  if (reserved.length) {
    throw new ApiError(
      403,
      ERROR_CODES.PERMISSION_RESERVED,
      'Only the Super Admin and Admin roles can change store settings',
      reserved.map((permission) => ({ path: 'body.permissions', message: permission })),
    );
  }
}

async function findRole(roleId, session = null) {
  const role = await Role.findById(roleId, null, { session });
  if (!role) throw roleNotFound();
  return role;
}

const roleTarget = (id) => ({ targetType: AUDIT_TARGET_TYPES.ROLE, targetId: id });

/** Runs `fn`; a guard refusal is audited as `entry` (outcome `denied`) and rethrown. */
async function auditDenials(entry, fn) {
  try {
    return await fn();
  } catch (err) {
    await audit.recordDenial(err, entry);
    throw err;
  }
}

/** The permission catalogue grouped by resource, in catalogue order. */
export function listPermissionCatalogue() {
  const groups = new Map();
  for (const permission of ALL_PERMISSIONS) {
    const resource = permission.split(':')[0];
    if (!groups.has(resource)) groups.set(resource, []);
    groups.get(resource).push(permission);
  }
  return [...groups].map(([resource, permissions]) => ({ resource, permissions }));
}

/** System roles first, then by name. */
export async function listRoles({ page, limit }) {
  const [roles, total] = await Promise.all([
    Role.find()
      .collation({ locale: 'en', strength: 2 })
      .sort({ isSystem: -1, name: 1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Role.countDocuments(),
  ]);
  const counts = await countStaffByRole(roles.map((r) => r._id));
  return {
    roles: roles.map((r) => toPublicRole(r, counts[r.id] ?? 0)),
    meta: paginationMeta({ page, limit, total }),
  };
}

export async function getRole(roleId) {
  const role = await findRole(roleId);
  return toPublicRole(role, await countStaffWithRole(role._id));
}

/**
 * Custom role. The slug comes from the name; duplicates surface as 409 (unique indexes).
 * The role and its `role.created` audit entry are committed together.
 */
export function createRole(actor, { name, description = '', permissions }, context = null) {
  const denied = {
    action: AUDIT_ACTIONS.ROLE_CREATE_DENIED,
    actor,
    metadata: { name, permissions },
    context,
  };
  return auditDenials(denied, async () => {
    const slug = toRoleSlug(name);
    if (SYSTEM_SLUGS.has(slug)) {
      throw ApiError.conflict(
        ERROR_CODES.DUPLICATE_RESOURCE,
        'This name is reserved for a system role',
        { fields: ['name'] },
      );
    }
    assertCanGrant(actor, permissions);
    assertRoleMayHold(slug, permissions);
    const role = await inTransaction(async (session) => {
      const [created] = await Role.create(
        [{ name, slug, description, permissions, isSystem: false }],
        { session },
      );
      await audit.record(
        {
          action: AUDIT_ACTIONS.ROLE_CREATED,
          actor,
          ...roleTarget(created._id),
          metadata: { name, slug, description, permissions },
          context,
        },
        { session },
      );
      return created;
    });
    return toPublicRole(role);
  });
}

const diffPermissions = (before, after) => ({
  before,
  after,
  added: after.filter((p) => !before.includes(p)),
  removed: before.filter((p) => !after.includes(p)),
});

/**
 * - `super_admin`: never editable (it always holds every permission).
 * - other system roles: description and permissions only (name and slug are fixed).
 * - custom roles: name, description, permissions. The slug never changes.
 * Added permissions must be held by the actor. Staff holding the role get the change on their
 * next request, because permissions are read from the database every time (D1).
 * Each actual change (rename, description, permissions) is audited in the same transaction,
 * with before/after values; unchanged values are not recorded.
 */
export async function updateRole(actor, roleId, changes, context = null) {
  const denied = {
    action: AUDIT_ACTIONS.ROLE_UPDATE_DENIED,
    actor,
    ...roleTarget(roleId),
    metadata: { requested: changes },
    context,
  };
  const role = await auditDenials(denied, () =>
    inTransaction(async (session) => {
      const current = await findRole(roleId, session);
      if (current.slug === SYSTEM_ROLES.SUPER_ADMIN) {
        throw protectedRole('The Super Admin role cannot be edited');
      }
      if (current.isSystem && changes.name !== undefined && changes.name !== current.name) {
        throw protectedRole('System roles cannot be renamed');
      }
      const events = [];
      if (changes.permissions) {
        const before = [...current.permissions];
        assertCanGrant(
          actor,
          changes.permissions.filter((p) => !before.includes(p)),
        );
        // The whole new list: a role that already lists a reserved permission must drop it.
        assertRoleMayHold(current.slug, changes.permissions);
        const diff = diffPermissions(before, changes.permissions);
        if (diff.added.length || diff.removed.length) {
          events.push([AUDIT_ACTIONS.ROLE_PERMISSIONS_CHANGED, diff]);
        }
        current.permissions = changes.permissions;
      }
      if (changes.name !== undefined && changes.name !== current.name) {
        events.push([AUDIT_ACTIONS.ROLE_RENAMED, { before: current.name, after: changes.name }]);
        current.name = changes.name;
      }
      if (changes.description !== undefined && changes.description !== current.description) {
        events.push([
          AUDIT_ACTIONS.ROLE_DESCRIPTION_CHANGED,
          { before: current.description, after: changes.description },
        ]);
        current.description = changes.description;
      }
      await current.save({ session });
      for (const [action, metadata] of events) {
        await audit.record(
          {
            action,
            actor,
            ...roleTarget(current._id),
            metadata: { ...metadata, slug: current.slug },
            context,
          },
          { session },
        );
      }
      return current;
    }),
  );
  return toPublicRole(role, await countStaffWithRole(role._id));
}

/** System roles, and roles still assigned to staff, cannot be deleted. */
export async function deleteRole(actor, roleId, context = null) {
  const denied = {
    action: AUDIT_ACTIONS.ROLE_DELETE_DENIED,
    actor,
    ...roleTarget(roleId),
    context,
  };
  await auditDenials(denied, () =>
    inTransaction(async (session) => {
      const role = await Role.findById(roleId).session(session);
      if (!role) throw roleNotFound();
      if (role.isSystem) throw protectedRole('System roles cannot be deleted');
      const assigned = await countStaffWithRole(role._id, { session });
      if (assigned > 0) {
        throw ApiError.conflict(
          ERROR_CODES.ROLE_IN_USE,
          'This role is assigned to staff. Give them another role first.',
          { staffCount: assigned },
        );
      }
      await Role.deleteOne({ _id: role._id }, { session });
      // The role document is gone: its last state lives on in the audit entry.
      await audit.record(
        {
          action: AUDIT_ACTIONS.ROLE_DELETED,
          actor,
          ...roleTarget(role._id),
          metadata: {
            name: role.name,
            slug: role.slug,
            description: role.description,
            permissions: [...role.permissions],
          },
          context,
        },
        { session },
      );
    }),
  );
}

/**
 * Used by `authenticate` on every staff request (D1): the role's current id, slug, name and
 * permissions, or null when the role does not exist (any more).
 * @returns {Promise<{ id: string, slug: string, name: string, permissions: string[] } | null>}
 */
export async function getRoleForPrincipal(roleId) {
  if (!roleId || !mongoose.isValidObjectId(roleId)) return null;
  const role = await Role.findById(roleId, { slug: 1, name: 1, permissions: 1 }).lean();
  return role
    ? { id: role._id.toString(), slug: role.slug, name: role.name, permissions: role.permissions }
    : null;
}

/** Roles by id, for listing staff: `{ [roleId]: { id, slug, name, permissions } }`. */
export async function getRolesById(roleIds) {
  // `sanitizeFilter` is on: the operator is built here from database ids, never from input.
  const roles = await Role.find(
    { _id: mongoose.trusted({ $in: roleIds }) },
    { slug: 1, name: 1, permissions: 1 },
  ).lean();
  return Object.fromEntries(
    roles.map((r) => [
      r._id.toString(),
      { id: r._id.toString(), slug: r.slug, name: r.name, permissions: r.permissions },
    ]),
  );
}

/**
 * Idempotent: creates the missing system roles from @shop/shared. Existing system roles keep
 * permission edits an admin made, except `super_admin`, which is always reset to the full
 * catalogue (it cannot be edited, and must gain permissions the catalogue adds).
 * @returns {Promise<{ created: string[], existing: string[] }>}
 */
export async function seedSystemRoles() {
  const created = [];
  const existing = [];
  for (const slug of Object.values(SYSTEM_ROLES)) {
    const { name, description } = SYSTEM_ROLE_DETAILS[slug];
    const permissions = [...SYSTEM_ROLE_PERMISSIONS[slug]];
    const defaults = { permissions, name, description };
    const isSuperAdmin = slug === SYSTEM_ROLES.SUPER_ADMIN;
    const result = await Role.updateOne(
      { slug },
      isSuperAdmin
        ? { $set: { isSystem: true, ...defaults } }
        : { $set: { isSystem: true }, $setOnInsert: defaults },
      { upsert: true, runValidators: true },
    );
    (result.upsertedCount ? created : existing).push(slug);
  }
  return { created, existing };
}

/**
 * Read-only: how each seeded system role differs from its current default in @shop/shared
 * (`seedSystemRoles` keeps admin edits, so roles seeded before a default changed keep the old
 * set, e.g. `support` with `order:update` from before Phase 7). Nothing is changed; an admin
 * applies a correction through PATCH /admin/roles/:id (audited).
 * @returns {Promise<Array<{ slug: string, id: string | null, missing: string[], extra: string[] }>>}
 */
export async function systemRoleDrift() {
  const roles = await Role.find({ isSystem: true }, { slug: 1, permissions: 1 }).lean();
  const bySlug = new Map(roles.map((r) => [r.slug, r]));
  return Object.values(SYSTEM_ROLES).map((slug) => {
    const role = bySlug.get(slug);
    const expected = SYSTEM_ROLE_PERMISSIONS[slug];
    const actual = role?.permissions ?? [];
    return {
      slug,
      id: role?._id.toString() ?? null,
      missing: role ? expected.filter((p) => !actual.includes(p)) : [...expected],
      extra: actual.filter((p) => !expected.includes(p)),
    };
  });
}

/** A seeded system role's id, or null if the roles have not been seeded. */
export async function getSystemRoleId(slug) {
  const role = await Role.findOne({ slug, isSystem: true }, { _id: 1 }).lean();
  return role?._id ?? null;
}
