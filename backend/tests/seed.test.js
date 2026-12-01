import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS, PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLE_PERMISSIONS, SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { verifyPassword } from '../src/lib/password.js';
import { AuditLog } from '../src/modules/audit/auditLog.model.js';
import { Role } from '../src/modules/roles/role.model.js';
import { User } from '../src/modules/users/user.model.js';
import {
  SeedError,
  maskEmail,
  parseSuperAdminConfig,
  runSeed,
} from '../src/scripts/seedDatabase.js';
import { createTestApp } from './helpers/testClient.js';
import { useTestDatabase } from './helpers/testDb.js';
import { signedInAccount } from './helpers/staff.js';

// Every test here runs against the in-memory replica set (useTestDatabase); nothing reads
// backend/.env or reaches a real database.
useTestDatabase();

const SEED_PASSWORD = 'seed only passphrase 42';
const config = (overrides = {}) =>
  parseSuperAdminConfig({
    SEED_SUPER_ADMIN_EMAIL: 'Owner@Example.com',
    SEED_SUPER_ADMIN_PASSWORD: SEED_PASSWORD,
    ...overrides,
  });

describe('seed configuration', () => {
  it('validates with the shared email, password and name rules', () => {
    expect(config()).toEqual({
      email: 'owner@example.com',
      password: SEED_PASSWORD,
      name: 'Super Admin',
    });
    expect(config({ SEED_SUPER_ADMIN_NAME: ' Grace Hopper ' }).name).toBe('Grace Hopper');
    expect(parseSuperAdminConfig({})).toBeNull();
  });

  it('rejects invalid values without echoing them', () => {
    for (const overrides of [
      { SEED_SUPER_ADMIN_EMAIL: 'not-an-email' },
      { SEED_SUPER_ADMIN_PASSWORD: 'short' },
      { SEED_SUPER_ADMIN_PASSWORD: 'password123' }, // common-password list
      { SEED_SUPER_ADMIN_PASSWORD: undefined },
    ]) {
      let error;
      try {
        config(overrides);
      } catch (err) {
        error = err;
      }
      expect(error).toBeInstanceOf(SeedError);
      expect(error.message).toMatch(/SEED_SUPER_ADMIN_/);
      for (const value of Object.values(overrides).filter(Boolean)) {
        expect(error.message).not.toContain(value);
      }
    }
  });

  it('masks the email in operator output', () => {
    expect(maskEmail('owner@example.com')).toBe('o***@example.com');
  });
});

describe('runSeed', () => {
  it('creates the five system roles and one super admin with an argon2id hash', async () => {
    const result = await runSeed({ superAdmin: config() });
    expect(result.roles.created.sort()).toEqual(Object.values(SYSTEM_ROLES).sort());
    expect(result.superAdmin).toEqual({ status: 'created', email: 'o***@example.com' });

    const roles = await Role.find({ isSystem: true });
    expect(roles).toHaveLength(5);
    for (const role of roles) {
      expect([...role.permissions].sort()).toEqual([...SYSTEM_ROLE_PERMISSIONS[role.slug]].sort());
    }

    const owner = await User.findOne({ email: 'owner@example.com' }).select('+passwordHash');
    const superRole = roles.find((r) => r.slug === SYSTEM_ROLES.SUPER_ADMIN);
    expect(owner).toMatchObject({ accountType: 'staff', status: 'active', name: 'Super Admin' });
    expect(owner.role.toString()).toBe(superRole.id);
    expect(owner.emailVerifiedAt).toBeInstanceOf(Date);
    expect(owner.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(owner.passwordHash).not.toContain(SEED_PASSWORD);
    expect(await verifyPassword(owner.passwordHash, SEED_PASSWORD)).toBe(true);
    expect(JSON.stringify(result)).not.toContain(SEED_PASSWORD);

    // Audited as a system action, committed with the account; no credential in the entry.
    const [entry] = await AuditLog.find().lean();
    expect(entry).toMatchObject({
      action: 'staff.seeded',
      actorType: 'system',
      actor: null,
      targetType: 'staff',
      metadata: { email: 'owner@example.com', role: { slug: 'super_admin' } },
    });
    expect(entry.targetId.equals(owner._id)).toBe(true);
    expect(JSON.stringify(entry)).not.toContain(SEED_PASSWORD);
    expect(JSON.stringify(entry)).not.toContain(owner.passwordHash);
  });

  it('is idempotent: a second run changes nothing and creates no second super admin', async () => {
    await runSeed({ superAdmin: config() });
    const before = await Role.find().sort({ slug: 1 }).lean();

    const second = await runSeed({
      superAdmin: config({ SEED_SUPER_ADMIN_EMAIL: 'b@example.com' }),
    });
    expect(second.roles).toEqual({ created: [], existing: Object.values(SYSTEM_ROLES) });
    expect(second.superAdmin).toEqual({ status: 'exists' });
    expect(await User.countDocuments()).toBe(1);
    expect(await Role.countDocuments()).toBe(5);
    const after = await Role.find().sort({ slug: 1 }).lean();
    expect(after.map((r) => [r.slug, r.name, r.permissions])).toEqual(
      before.map((r) => [r.slug, r.name, r.permissions]),
    );
  });

  it('keeps admin edits to system roles but always restores super_admin to every permission', async () => {
    await runSeed({ superAdmin: config() });
    await Role.updateOne({ slug: SYSTEM_ROLES.SUPPORT }, { permissions: [P.DASHBOARD_READ] });
    await Role.updateOne({ slug: SYSTEM_ROLES.SUPER_ADMIN }, { permissions: [P.DASHBOARD_READ] });
    await Role.create({ name: 'Custom', slug: 'custom', permissions: [P.ORDER_READ] });

    await runSeed({ superAdmin: null });
    expect((await Role.findOne({ slug: SYSTEM_ROLES.SUPPORT })).permissions).toEqual([
      P.DASHBOARD_READ,
    ]);
    expect((await Role.findOne({ slug: SYSTEM_ROLES.SUPER_ADMIN })).permissions).toHaveLength(
      ALL_PERMISSIONS.length,
    );
    expect(await Role.exists({ slug: 'custom' })).toBeTruthy(); // custom roles untouched
  });

  it('requires seed credentials only when no active super admin exists (roles are still seeded)', async () => {
    await expect(runSeed({ superAdmin: null })).rejects.toThrow(/SEED_SUPER_ADMIN_EMAIL/);
    expect(await Role.countDocuments({ isSystem: true })).toBe(5);
    expect(await User.countDocuments()).toBe(0);
  });

  it('creates a new super admin when the only existing one is suspended', async () => {
    await runSeed({ superAdmin: config() });
    await User.updateOne({ email: 'owner@example.com' }, { status: 'suspended' });
    const result = await runSeed({
      superAdmin: config({ SEED_SUPER_ADMIN_EMAIL: 'second@example.com' }),
    });
    expect(result.superAdmin.status).toBe('created');
  });

  it('never converts an existing account (customer or otherwise) into the super admin', async () => {
    await User.create({ name: 'Ada', email: 'owner@example.com', passwordHash: 'x' });
    await expect(runSeed({ superAdmin: config() })).rejects.toThrow(/already belongs/);
    const ada = await User.findOne({ email: 'owner@example.com' });
    expect(ada.accountType).toBe('customer');
    expect(ada.role).toBeNull();
  });

  it('the seeded super admin can use the admin API (real session, permissions from MongoDB)', async () => {
    await runSeed({ superAdmin: config() });
    const app = createTestApp();
    const owner = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPER_ADMIN });
    expect((await owner.get('/api/v1/admin/roles')).status).toBe(200);
    expect((await request(app).get('/api/v1/admin/roles')).status).toBe(401);
  });
});

describe('seed CLI (npm run seed)', () => {
  it('refuses to run under NODE_ENV=test before loading configuration or connecting', () => {
    const script = fileURLToPath(new URL('../src/scripts/seed.js', import.meta.url));
    const started = Date.now();
    const result = spawnSync(process.execPath, [script], {
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        NODE_ENV: 'test',
        // Unreachable on purpose: the script must exit before it would ever try to connect.
        MONGODB_URI: 'mongodb://127.0.0.1:1/shop_test',
        SEED_SUPER_ADMIN_EMAIL: 'owner@example.com',
        SEED_SUPER_ADMIN_PASSWORD: SEED_PASSWORD,
      },
      encoding: 'utf8',
      timeout: 15_000,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/Refusing to seed: NODE_ENV=test/);
    expect(`${result.stdout}${result.stderr}`).not.toContain(SEED_PASSWORD);
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('is not part of server startup', async () => {
    const { readFile } = await import('node:fs/promises');
    const server = await readFile(new URL('../src/server.js', import.meta.url), 'utf8');
    const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
    expect(server).not.toMatch(/seed/i);
    expect(app).not.toMatch(/seed/i);
  });
});
