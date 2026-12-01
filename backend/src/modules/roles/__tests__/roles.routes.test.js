import mongoose from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS, PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLE_PERMISSIONS, SYSTEM_ROLES, hasPermission } from '@shop/shared/constants/roles';
import { createAdminRouter } from '../../../api/v1/admin.js';
import { User } from '../../users/user.model.js';
import { Role } from '../role.model.js';
import { seedSystemRoles } from '../roles.service.js';
import { createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';

useTestDatabase();
const app = createTestApp();

beforeEach(async () => {
  await seedSystemRoles();
});

const staff = (roleSlug, options) => signedInAccount(app, { roleSlug, ...options });
const superAdmin = () => staff(SYSTEM_ROLES.SUPER_ADMIN);
const roleBySlug = (slug) => Role.findOne({ slug });

async function customRole(name, permissions = []) {
  return Role.create({ name, slug: name.toLowerCase().replace(/\W+/g, '_'), permissions });
}

describe('system role permission mapping (seeded from @shop/shared)', () => {
  it('seeds exactly the five system roles with the shared permission sets', async () => {
    const roles = await Role.find({ isSystem: true });
    expect(roles.map((r) => r.slug).sort()).toEqual(Object.values(SYSTEM_ROLES).sort());
    for (const role of roles) {
      expect([...role.permissions].sort()).toEqual([...SYSTEM_ROLE_PERMISSIONS[role.slug]].sort());
      expect(role.permissions.every((p) => ALL_PERMISSIONS.includes(p))).toBe(true);
    }
  });

  it.each(Object.values(SYSTEM_ROLES))('%s has the documented capabilities', async (slug) => {
    const role = await roleBySlug(slug);
    const user = { role: slug, permissions: role.permissions };
    const can = (p) => hasPermission(user, p);
    expect(can(P.DASHBOARD_READ)).toBe(true);
    const expectations = {
      [SYSTEM_ROLES.SUPER_ADMIN]: { all: ALL_PERMISSIONS },
      [SYSTEM_ROLES.ADMIN]: {
        yes: [P.PRODUCT_DELETE, P.ORDER_REFUND, P.SETTINGS_UPDATE, P.AUDIT_READ, P.ROLE_READ],
        no: [P.ROLE_MANAGE, P.STAFF_MANAGE],
      },
      [SYSTEM_ROLES.CATALOG_MANAGER]: {
        yes: [P.PRODUCT_CREATE, P.CATEGORY_DELETE, P.INVENTORY_UPDATE, P.MEDIA_UPLOAD],
        no: [P.ORDER_READ, P.CUSTOMER_READ, P.ROLE_READ, P.STAFF_MANAGE, P.SETTINGS_UPDATE],
      },
      [SYSTEM_ROLES.ORDER_MANAGER]: {
        yes: [P.ORDER_UPDATE, P.ORDER_CANCEL, P.ORDER_NOTE, P.ORDER_REFUND, P.CUSTOMER_READ],
        no: [P.PRODUCT_UPDATE, P.CUSTOMER_UPDATE, P.ROLE_READ, P.STAFF_MANAGE],
      },
      [SYSTEM_ROLES.SUPPORT]: {
        yes: [P.ORDER_READ, P.ORDER_NOTE, P.REVIEW_MODERATE, P.CUSTOMER_READ],
        no: [P.ORDER_UPDATE, P.ORDER_CANCEL, P.ORDER_REFUND, P.PRODUCT_READ, P.STAFF_MANAGE],
      },
    }[slug];
    for (const p of expectations.all ?? []) expect(can(p)).toBe(true);
    for (const p of expectations.yes ?? []) expect(can(p)).toBe(true);
    for (const p of expectations.no ?? []) expect(can(p)).toBe(false);
  });
});

describe('admin router: deny by default', () => {
  it('every admin route declares at least one permission through authorize()', () => {
    const routes = [];
    const walk = (stack) => {
      for (const layer of stack) {
        if (layer.route) {
          const declared = layer.route.stack.flatMap((l) => l.handle.requiredPermissions ?? []);
          routes.push({ path: layer.route.path, declared });
        } else if (layer.handle?.stack) {
          walk(layer.handle.stack);
        }
      }
    };
    walk(createAdminRouter().stack);
    expect(routes.length).toBeGreaterThanOrEqual(6);
    for (const route of routes) expect(route.declared.length, route.path).toBeGreaterThan(0);
  });

  it('rejects anonymous requests with 401, including unknown admin paths', async () => {
    for (const path of ['/api/v1/admin/roles', '/api/v1/admin/does-not-exist']) {
      const res = await request(app).get(path);
      expect(res.status, path).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    }
  });

  it('rejects customers with 403, even on unknown admin paths (no admin route mapping)', async () => {
    const customer = await signedInAccount(app, { accountType: 'customer' });
    for (const path of ['/api/v1/admin/roles', '/api/v1/admin/permissions', '/api/v1/admin/x']) {
      const res = await customer.get(path);
      expect(res.status, path).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
    expect(
      (await customer.post('/api/v1/admin/roles', { name: 'x', permissions: [] })).status,
    ).toBe(403);
  });

  it('rejects staff without the required permission (403) and admits staff with it', async () => {
    const support = await staff(SYSTEM_ROLES.SUPPORT);
    const denied = await support.get('/api/v1/admin/roles');
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');

    const admin = await staff(SYSTEM_ROLES.ADMIN); // has role:read, not role:manage
    expect((await admin.get('/api/v1/admin/roles')).status).toBe(200);
    expect(
      (await admin.post('/api/v1/admin/roles', { name: 'Nope', permissions: [] })).status,
    ).toBe(403);
  });

  it('ignores role or permission claims sent by the client', async () => {
    const support = await staff(SYSTEM_ROLES.SUPPORT);
    const res = await support
      .get('/api/v1/admin/roles')
      .set('X-Role', 'super_admin')
      .set('X-Permissions', 'role:read');
    expect(res.status).toBe(403);
    const body = await support.post('/api/v1/admin/roles', {
      name: 'Sneaky',
      permissions: [],
      role: 'super_admin',
    });
    expect([400, 403]).toContain(body.status);
    expect(await Role.countDocuments({ slug: 'sneaky' })).toBe(0);
  });

  it('rejects suspended and deleted staff (their session no longer authenticates)', async () => {
    const suspended = await staff(SYSTEM_ROLES.SUPER_ADMIN, { status: 'suspended' });
    expect((await suspended.get('/api/v1/admin/roles')).status).toBe(401);

    const removed = await superAdmin();
    await User.updateOne({ _id: removed.userId }, { deletedAt: new Date(), status: 'deleted' });
    expect((await removed.get('/api/v1/admin/roles')).status).toBe(401);
  });

  it('rejects staff without a valid role (none assigned, or the role no longer exists)', async () => {
    const orphan = await signedInAccount(app, { roleId: new mongoose.Types.ObjectId() });
    const unassigned = await signedInAccount(app, { roleId: null });
    for (const client of [orphan, unassigned]) {
      const res = await client.get('/api/v1/admin/permissions');
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('answers 404 to staff for unknown admin paths', async () => {
    const res = await (await superAdmin()).get('/api/v1/admin/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
  });

  it('keeps the CSRF origin check on admin mutations', async () => {
    const admin = await superAdmin();
    const res = await admin
      .post('/api/v1/admin/roles', { name: 'Evil Role', permissions: [] })
      .set('Origin', 'https://evil.example');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('INVALID_ORIGIN');
    expect(await Role.countDocuments({ slug: 'evil_role' })).toBe(0);
  });
});

describe('role changes take effect on the next request (permissions read from MongoDB)', () => {
  it('a permission added to or removed from the role applies immediately', async () => {
    const admin = await superAdmin();
    const support = await staff(SYSTEM_ROLES.SUPPORT);
    const supportRole = await roleBySlug(SYSTEM_ROLES.SUPPORT);
    expect((await support.get('/api/v1/admin/roles')).status).toBe(403);

    const granted = await admin.patch(`/api/v1/admin/roles/${supportRole.id}`, {
      permissions: [...supportRole.permissions, P.ROLE_READ],
    });
    expect(granted.status).toBe(200);
    expect((await support.get('/api/v1/admin/roles')).status).toBe(200);

    await admin.patch(`/api/v1/admin/roles/${supportRole.id}`, {
      permissions: supportRole.permissions,
    });
    expect((await support.get('/api/v1/admin/roles')).status).toBe(403);
  });

  it('assigning the staff member another role applies immediately', async () => {
    const member = await staff(SYSTEM_ROLES.SUPPORT);
    expect((await member.get('/api/v1/admin/roles')).status).toBe(403);
    await User.updateOne({ _id: member.userId }, { role: (await roleBySlug('admin'))._id });
    expect((await member.get('/api/v1/admin/roles')).status).toBe(200);
  });
});

describe('permission matrix: system roles × role endpoints', () => {
  const ENDPOINTS = [
    {
      name: 'GET /permissions',
      permission: P.ROLE_READ,
      ok: 200,
      send: (c) => c.get('/api/v1/admin/permissions'),
    },
    {
      name: 'GET /roles',
      permission: P.ROLE_READ,
      ok: 200,
      send: (c) => c.get('/api/v1/admin/roles'),
    },
    {
      name: 'GET /roles/:id',
      permission: P.ROLE_READ,
      ok: 200,
      send: (c, t) => c.get(`/api/v1/admin/roles/${t.id}`),
    },
    {
      name: 'POST /roles',
      permission: P.ROLE_MANAGE,
      ok: 201,
      send: (c, t) =>
        c.post('/api/v1/admin/roles', { name: `Matrix ${t.id.slice(-6)}`, permissions: [] }),
    },
    {
      name: 'PATCH /roles/:id',
      permission: P.ROLE_MANAGE,
      ok: 200,
      send: (c, t) => c.patch(`/api/v1/admin/roles/${t.id}`, { description: 'changed' }),
    },
    {
      name: 'DELETE /roles/:id',
      permission: P.ROLE_MANAGE,
      ok: 204,
      send: (c, t) => c.delete(`/api/v1/admin/roles/${t.id}`),
    },
  ];
  const cases = Object.values(SYSTEM_ROLES).flatMap((slug) =>
    ENDPOINTS.map((endpoint) => [slug, endpoint.name, endpoint]),
  );

  it.each(cases)('%s → %s', async (slug, name, endpoint) => {
    const client = await staff(slug);
    const target = await customRole(`Target ${new mongoose.Types.ObjectId().toString()}`);
    const allowed = hasPermission(
      { role: slug, permissions: SYSTEM_ROLE_PERMISSIONS[slug] },
      endpoint.permission,
    );
    const res = await endpoint.send(client, target);
    expect(res.status).toBe(allowed ? endpoint.ok : 403);
  });

  it('a custom role gets exactly the endpoints its permissions allow', async () => {
    await customRole('Role Reader', [P.ROLE_READ]);
    const reader = await staff('role_reader');
    expect((await reader.get('/api/v1/admin/roles')).status).toBe(200);
    expect((await reader.get('/api/v1/admin/permissions')).status).toBe(200);
    expect(
      (await reader.post('/api/v1/admin/roles', { name: 'X Role', permissions: [] })).status,
    ).toBe(403);
  });
});

describe('custom role CRUD', () => {
  it('creates, reads, lists, updates and deletes a custom role', async () => {
    const admin = await superAdmin();
    const created = await admin.post('/api/v1/admin/roles', {
      name: '  Content Editor ',
      description: 'Edits copy',
      permissions: [P.PRODUCT_READ, P.PRODUCT_UPDATE],
    });
    expect(created.status).toBe(201);
    const role = created.body.data.role;
    expect(role).toMatchObject({
      name: 'Content Editor',
      slug: 'content_editor',
      description: 'Edits copy',
      permissions: [P.PRODUCT_READ, P.PRODUCT_UPDATE],
      isSystem: false,
      editable: true,
      deletable: true,
      staffCount: 0,
    });

    const read = await admin.get(`/api/v1/admin/roles/${role.id}`);
    expect(read.body.data.role.slug).toBe('content_editor');

    const list = await admin.get('/api/v1/admin/roles?limit=100');
    expect(list.body.meta).toMatchObject({ page: 1, limit: 100, total: 6 });
    expect(list.body.data.slice(0, 5).every((r) => r.isSystem)).toBe(true); // system roles first
    expect(list.body.data.at(-1).slug).toBe('content_editor');

    const renamed = await admin.patch(`/api/v1/admin/roles/${role.id}`, {
      name: 'Copy Editor',
      permissions: [P.PRODUCT_READ],
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body.data.role).toMatchObject({
      name: 'Copy Editor',
      slug: 'content_editor', // the slug never changes
      permissions: [P.PRODUCT_READ],
    });

    expect((await admin.delete(`/api/v1/admin/roles/${role.id}`)).status).toBe(204);
    expect((await admin.get(`/api/v1/admin/roles/${role.id}`)).body.error.code).toBe(
      'ROLE_NOT_FOUND',
    );
  });

  it('paginates the list (limit ≤ 100)', async () => {
    const admin = await superAdmin();
    const page = await admin.get('/api/v1/admin/roles?page=2&limit=2');
    expect(page.body.data).toHaveLength(2);
    expect(page.body.meta).toMatchObject({ page: 2, limit: 2, total: 5, totalPages: 3 });
    expect((await admin.get('/api/v1/admin/roles?limit=101')).status).toBe(400);
    expect((await admin.get('/api/v1/admin/roles?sort=name')).status).toBe(400);
  });

  it('returns the permission catalogue grouped by resource', async () => {
    const res = await (await superAdmin()).get('/api/v1/admin/permissions');
    const groups = res.body.data.groups;
    expect(groups.flatMap((g) => g.permissions)).toEqual([...ALL_PERMISSIONS]);
    expect(groups.find((g) => g.resource === 'role').permissions).toEqual([
      P.ROLE_READ,
      P.ROLE_MANAGE,
    ]);
  });
});

describe('role validation', () => {
  it('rejects unknown, duplicate or missing permissions', async () => {
    const admin = await superAdmin();
    const unknown = await admin.post('/api/v1/admin/roles', {
      name: 'Bad Role',
      permissions: ['product:fly'],
    });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.details[0].path).toBe('body.permissions.0');

    const duplicate = await admin.post('/api/v1/admin/roles', {
      name: 'Bad Role',
      permissions: [P.PRODUCT_READ, P.PRODUCT_READ],
    });
    expect(duplicate.status).toBe(400);
    expect((await admin.post('/api/v1/admin/roles', { name: 'Bad Role' })).status).toBe(400);
    expect(await Role.countDocuments({ slug: 'bad_role' })).toBe(0);
  });

  it('rejects mass assignment of slug, isSystem or unknown fields', async () => {
    const admin = await superAdmin();
    for (const extra of [{ slug: 'super_admin' }, { isSystem: true }, { staffCount: 9 }]) {
      const res = await admin.post('/api/v1/admin/roles', {
        name: 'Extra Role',
        permissions: [],
        ...extra,
      });
      expect(res.status).toBe(400);
    }
    const target = await customRole('Target Role');
    expect((await admin.patch(`/api/v1/admin/roles/${target.id}`, { isSystem: true })).status).toBe(
      400,
    );
    expect((await admin.patch(`/api/v1/admin/roles/${target.id}`, {})).status).toBe(400);
  });

  it('rejects invalid names and ids', async () => {
    const admin = await superAdmin();
    for (const name of ['', 'x', 'a'.repeat(61), '<script>', 'ক খ']) {
      const res = await admin.post('/api/v1/admin/roles', { name, permissions: [] });
      expect(res.status, name).toBe(400);
    }
    expect((await admin.get('/api/v1/admin/roles/not-an-id')).status).toBe(400);
    const missing = await admin.get(`/api/v1/admin/roles/${new mongoose.Types.ObjectId()}`);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('ROLE_NOT_FOUND');
  });

  it('rejects duplicate names (case-insensitive) and slugs with 409', async () => {
    const admin = await superAdmin();
    const create = (name) => admin.post('/api/v1/admin/roles', { name, permissions: [] });
    expect((await create('Content Editor')).status).toBe(201);

    const sameName = await create('content editor');
    expect(sameName.status).toBe(409);
    expect(sameName.body.error).toMatchObject({ code: 'DUPLICATE_RESOURCE' });

    const sameSlug = await create('Content-Editor');
    expect(sameSlug.status).toBe(409);
    expect(sameSlug.body.error.details.fields).toEqual(['slug']);

    const other = (await create('Writer')).body.data.role;
    const rename = await admin.patch(`/api/v1/admin/roles/${other.id}`, { name: 'CONTENT EDITOR' });
    expect(rename.status).toBe(409);
    expect(await Role.countDocuments({ isSystem: false })).toBe(2);
  });

  it('reserves system role names and slugs for system roles', async () => {
    const admin = await superAdmin();
    for (const name of ['Super Admin', 'super-admin', 'SUPER_ADMIN', 'Admin', 'Order Manager']) {
      const res = await admin.post('/api/v1/admin/roles', { name, permissions: [] });
      expect(res.status, name).toBe(409);
    }
    expect(await Role.countDocuments()).toBe(5);
  });

  it('reserves system slugs even before the system roles are seeded', async () => {
    // A custom role with the super_admin slug would get every permission (hasPermission).
    await customRole('Owners', [P.ROLE_MANAGE]);
    const owner = await staff('owners');
    await Role.deleteMany({ isSystem: true });
    for (const name of ['Super Admin', 'Admin', 'Support']) {
      const res = await owner.post('/api/v1/admin/roles', { name, permissions: [] });
      expect(res.status, name).toBe(409);
      expect(res.body.error.message).toBe('This name is reserved for a system role');
    }
    expect(await Role.countDocuments()).toBe(1);
  });
});

describe('protected system roles', () => {
  it('super_admin cannot be edited at all', async () => {
    const admin = await superAdmin();
    const role = await roleBySlug(SYSTEM_ROLES.SUPER_ADMIN);
    for (const body of [{ permissions: [] }, { description: 'x' }, { name: 'Owner' }]) {
      const res = await admin.patch(`/api/v1/admin/roles/${role.id}`, body);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('SYSTEM_ROLE_PROTECTED');
    }
    expect((await roleBySlug(SYSTEM_ROLES.SUPER_ADMIN)).permissions).toHaveLength(
      ALL_PERMISSIONS.length,
    );
  });

  it('other system roles keep their name, but description and permissions can change', async () => {
    const admin = await superAdmin();
    const role = await roleBySlug(SYSTEM_ROLES.SUPPORT);
    const rename = await admin.patch(`/api/v1/admin/roles/${role.id}`, { name: 'Helpdesk' });
    expect(rename.status).toBe(403);
    expect(rename.body.error.code).toBe('SYSTEM_ROLE_PROTECTED');

    const edit = await admin.patch(`/api/v1/admin/roles/${role.id}`, {
      name: 'Support', // unchanged name is accepted
      description: 'Front-line help',
      permissions: [P.DASHBOARD_READ, P.ORDER_READ],
    });
    expect(edit.status).toBe(200);
    expect(edit.body.data.role).toMatchObject({
      name: 'Support',
      isSystem: true,
      editable: true,
      deletable: false,
      permissions: [P.DASHBOARD_READ, P.ORDER_READ],
    });
  });

  it('no system role can be deleted', async () => {
    const admin = await superAdmin();
    for (const slug of Object.values(SYSTEM_ROLES)) {
      const role = await roleBySlug(slug);
      const res = await admin.delete(`/api/v1/admin/roles/${role.id}`);
      expect(res.status, slug).toBe(403);
      expect(res.body.error.code).toBe('SYSTEM_ROLE_PROTECTED');
    }
    expect(await Role.countDocuments({ isSystem: true })).toBe(5);
  });
});

describe('role in use', () => {
  it('cannot be deleted while assigned to staff, and reports the count', async () => {
    const admin = await superAdmin();
    const role = await customRole('Packers', [P.ORDER_READ]);
    await staff('packers');
    await staff('packers', { status: 'suspended' }); // suspended staff still hold the role

    const detail = await admin.get(`/api/v1/admin/roles/${role.id}`);
    expect(detail.body.data.role.staffCount).toBe(2);

    const res = await admin.delete(`/api/v1/admin/roles/${role.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'ROLE_IN_USE', details: { staffCount: 2 } });
    expect(await Role.exists({ _id: role._id })).toBeTruthy();

    // Once nobody holds it (here: reassigned directly; staff management comes later in Phase 2).
    const admins = await roleBySlug('admin');
    await User.updateMany({ role: role._id }, { role: admins._id });
    expect((await admin.delete(`/api/v1/admin/roles/${role.id}`)).status).toBe(204);
  });
});

describe('escalation guards', () => {
  it('staff cannot create or extend a role with permissions they do not hold', async () => {
    await customRole('Role Manager', [P.ROLE_READ, P.ROLE_MANAGE, P.ORDER_READ]);
    const manager = await staff('role_manager');

    const create = await manager.post('/api/v1/admin/roles', {
      name: 'Power Role',
      permissions: [P.ORDER_READ, P.STAFF_MANAGE, P.PRODUCT_DELETE],
    });
    expect(create.status).toBe(403);
    expect(create.body.error.code).toBe('ESCALATION_FORBIDDEN');
    expect(create.body.error.details.map((d) => d.message)).toEqual([
      P.STAFF_MANAGE,
      P.PRODUCT_DELETE,
    ]);
    expect(await Role.countDocuments({ slug: 'power_role' })).toBe(0);

    const subset = await manager.post('/api/v1/admin/roles', {
      name: 'Order Viewer',
      permissions: [P.ORDER_READ],
    });
    expect(subset.status).toBe(201);

    const target = subset.body.data.role;
    const extend = await manager.patch(`/api/v1/admin/roles/${target.id}`, {
      permissions: [P.ORDER_READ, P.ORDER_REFUND],
    });
    expect(extend.status).toBe(403);
    expect(extend.body.error.code).toBe('ESCALATION_FORBIDDEN');

    // Extending a system role is covered by the same rule.
    const adminRole = await roleBySlug('catalog_manager');
    const sys = await manager.patch(`/api/v1/admin/roles/${adminRole.id}`, {
      permissions: [...adminRole.permissions, P.STAFF_MANAGE],
    });
    expect(sys.status).toBe(403);
  });

  it('removing permissions, or keeping ones already on the role, is not an escalation', async () => {
    await customRole('Role Manager', [P.ROLE_READ, P.ROLE_MANAGE]);
    const manager = await staff('role_manager');
    const target = await customRole('Wide Role', [P.PRODUCT_READ, P.ORDER_REFUND]);

    // ORDER_REFUND stays (already on the role); PRODUCT_READ is removed.
    const res = await manager.patch(`/api/v1/admin/roles/${target.id}`, {
      permissions: [P.ORDER_REFUND],
      description: 'narrowed',
    });
    expect(res.status).toBe(200);
    expect(res.body.data.role.permissions).toEqual([P.ORDER_REFUND]);
  });

  it('super admins may grant any permission that is not reserved', async () => {
    const admin = await superAdmin();
    const res = await admin.post('/api/v1/admin/roles', {
      name: 'Everything But',
      permissions: ALL_PERMISSIONS.filter(
        (p) =>
          p !== P.STAFF_MANAGE && p !== P.SETTINGS_UPDATE && p !== P.EMAIL_NOTIFICATIONS_MANAGE,
      ),
    });
    expect(res.status).toBe(201);
  });
});

describe('changing settings is reserved for Super Admin and Admin', () => {
  const SETTINGS = '/api/v1/admin/settings';
  const change = (as) => as.patch(SETTINGS, { store: { storeName: 'Changed' } });

  it('only the Super Admin and Admin system roles can change settings', async () => {
    for (const slug of Object.values(SYSTEM_ROLES)) {
      const member = await staff(slug);
      const allowed = slug === SYSTEM_ROLES.SUPER_ADMIN || slug === SYSTEM_ROLES.ADMIN;
      expect((await change(member)).status, slug).toBe(allowed ? 200 : 403);
    }
  });

  it('no custom role can be given settings:update, not even by a Super Admin', async () => {
    const admin = await superAdmin();
    const res = await admin.post('/api/v1/admin/roles', {
      name: 'Site Editor',
      permissions: [P.SETTINGS_READ, P.SETTINGS_UPDATE],
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PERMISSION_RESERVED');
    expect(res.body.error.details.map((d) => d.message)).toEqual([P.SETTINGS_UPDATE]);
    expect(await Role.countDocuments({ slug: 'site_editor' })).toBe(0);

    // settings:read alone is fine (they can look, not change).
    const reader = await admin.post('/api/v1/admin/roles', {
      name: 'Site Viewer',
      permissions: [P.SETTINGS_READ],
    });
    expect(reader.status).toBe(201);
    const extend = await admin.patch(`/api/v1/admin/roles/${reader.body.data.role.id}`, {
      permissions: [P.SETTINGS_READ, P.SETTINGS_UPDATE],
    });
    expect(extend.status).toBe(403);
    expect(extend.body.error.code).toBe('PERMISSION_RESERVED');
    const viewer = await staff('site_viewer');
    expect((await viewer.get(SETTINGS)).status).toBe(200);
    expect((await change(viewer)).status).toBe(403);
  });

  it('other system roles cannot be given it either', async () => {
    const admin = await superAdmin();
    for (const slug of [
      SYSTEM_ROLES.CATALOG_MANAGER,
      SYSTEM_ROLES.ORDER_MANAGER,
      SYSTEM_ROLES.SUPPORT,
    ]) {
      const role = await roleBySlug(slug);
      const res = await admin.patch(`/api/v1/admin/roles/${role.id}`, {
        permissions: [...role.permissions, P.SETTINGS_UPDATE],
      });
      expect(res.status, slug).toBe(403);
      expect(res.body.error.code).toBe('PERMISSION_RESERVED');
    }
  });

  it('a role that lists it in the database (e.g. older data) still cannot change settings', async () => {
    await customRole('Legacy Editor', [P.SETTINGS_READ, P.SETTINGS_UPDATE]);
    const legacy = await staff('legacy_editor');
    expect((await change(legacy)).status).toBe(403);
    const session = await legacy.get('/api/v1/auth/session');
    expect(session.status).toBe(200);

    // The role can be cleaned up: removing it is allowed, keeping it is not.
    const admin = await superAdmin();
    const role = await roleBySlug('legacy_editor');
    const keep = await admin.patch(`/api/v1/admin/roles/${role.id}`, {
      description: 'x',
      permissions: [P.SETTINGS_READ, P.SETTINGS_UPDATE],
    });
    expect(keep.status).toBe(403);
    const clean = await admin.patch(`/api/v1/admin/roles/${role.id}`, {
      permissions: [P.SETTINGS_READ],
    });
    expect(clean.status).toBe(200);
  });

  it('the Admin role keeps it (and a Super Admin may remove it from Admin)', async () => {
    const admin = await superAdmin();
    const role = await roleBySlug(SYSTEM_ROLES.ADMIN);
    const res = await admin.patch(`/api/v1/admin/roles/${role.id}`, {
      permissions: role.permissions.filter((p) => p !== P.SETTINGS_UPDATE),
    });
    expect(res.status).toBe(200);
    expect((await change(await staff(SYSTEM_ROLES.ADMIN))).status).toBe(403);
    const back = await admin.patch(`/api/v1/admin/roles/${role.id}`, {
      permissions: [...res.body.data.role.permissions, P.SETTINGS_UPDATE],
    });
    expect(back.status).toBe(200);
    expect((await change(await staff(SYSTEM_ROLES.ADMIN))).status).toBe(200);
  });
});
