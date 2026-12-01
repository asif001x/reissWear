import { spawnSync } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { verifyPassword } from '../src/lib/password.js';
import { AuditLog } from '../src/modules/audit/auditLog.model.js';
import { Role } from '../src/modules/roles/role.model.js';
import { seedSystemRoles } from '../src/modules/roles/roles.service.js';
import { User } from '../src/modules/users/user.model.js';
import {
  BootstrapError,
  bootstrapSuperAdmin,
  parseBootstrapInput,
} from '../src/scripts/superAdminBootstrap.js';
import { assertBootstrapTarget } from '../src/scripts/bootstrapTarget.js';
import { UnsafeDatabaseError } from '../src/scripts/localDatabaseGuard.js';
import { askHidden, PromptCancelled } from '../src/scripts/terminalPrompt.js';
import { accountWithPassword } from './helpers/staff.js';
import { browser, createTestApp } from './helpers/testClient.js';
import { useTestDatabase } from './helpers/testDb.js';

// First Super Admin bootstrap (`npm run admin:bootstrap`). The test password is a throwaway
// literal; assertions never print it (they compare, they do not log).

useTestDatabase();
const app = createTestApp();

const SECRET = 'first owner passphrase 42';
const INPUT = {
  name: 'Store Owner',
  email: 'Owner@Example.com',
  password: SECRET,
  confirmPassword: SECRET,
};

beforeEach(async () => {
  await seedSystemRoles();
});

const superAdminRole = () => Role.findOne({ slug: SYSTEM_ROLES.SUPER_ADMIN }).lean();

describe('input validation', () => {
  it('normalises the email and keeps the password out of every error message', () => {
    expect(parseBootstrapInput(INPUT)).toEqual({
      name: 'Store Owner',
      email: 'owner@example.com',
      password: SECRET,
    });
    for (const bad of [
      { ...INPUT, email: 'not-an-email' },
      { ...INPUT, password: 'short', confirmPassword: 'short' },
      { ...INPUT, password: 'password123', confirmPassword: 'password123' },
      { ...INPUT, confirmPassword: `${SECRET}!` },
      { ...INPUT, name: '   ' },
    ]) {
      let error;
      try {
        parseBootstrapInput(bad);
      } catch (err) {
        error = err;
      }
      expect(error).toBeInstanceOf(BootstrapError);
      expect(error.message).toMatch(/Nothing was changed/);
      expect(error.message).not.toContain(bad.password);
      expect(error.message).not.toContain(bad.confirmPassword);
    }
  });
});

describe('bootstrapSuperAdmin', () => {
  it('creates one active, verified STAFF account with the super_admin role and an argon2id hash', async () => {
    const created = await bootstrapSuperAdmin(parseBootstrapInput(INPUT));
    expect(created.email).toBe('o***@example.com');

    const user = await User.findById(created.id).select('+passwordHash').lean();
    const role = await superAdminRole();
    expect(user).toMatchObject({
      name: 'Store Owner',
      email: 'owner@example.com',
      accountType: 'staff',
      status: 'active',
      deletedAt: null,
    });
    expect(user.role.toString()).toBe(role._id.toString());
    expect(user.emailVerifiedAt).toBeInstanceOf(Date);
    expect(user.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(user.passwordHash).not.toContain(SECRET);
    expect(await verifyPassword(user.passwordHash, SECRET)).toBe(true);

    const entry = await AuditLog.findOne({ action: 'staff.seeded' }).lean();
    expect(entry).toMatchObject({ actorType: 'system', targetType: 'staff' });
    expect(entry.targetId.toString()).toBe(created.id);
    expect(entry.metadata).toMatchObject({ via: 'bootstrap_script' });
    expect(JSON.stringify(entry)).not.toContain(SECRET);
  });

  it('the new account signs in at /auth/admin/login with full access, and not as a customer', async () => {
    await bootstrapSuperAdmin(parseBootstrapInput(INPUT));
    const admin = browser(app);
    const res = await admin.post('/api/v1/auth/admin/login', {
      email: 'owner@example.com',
      password: SECRET,
    });
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ accountType: 'staff', role: 'super_admin' });
    expect(JSON.stringify(res.body)).not.toContain(SECRET);
    expect((await admin.get('/api/v1/admin/roles')).status).toBe(200);
    expect((await admin.get('/api/v1/admin/settings')).status).toBe(200);

    const customerLogin = await browser(app).post('/api/v1/auth/login', {
      email: 'owner@example.com',
      password: SECRET,
    });
    expect(customerLogin.status).toBe(401);
  });

  it.each(['active', 'invited', 'suspended'])(
    'refuses while a Super Admin exists (%s); nothing is created',
    async (status) => {
      await accountWithPassword({
        email: 'existing.owner@example.com',
        roleSlug: SYSTEM_ROLES.SUPER_ADMIN,
        status,
      });
      const before = await User.countDocuments();
      await expect(bootstrapSuperAdmin(parseBootstrapInput(INPUT))).rejects.toThrow(
        /A Super Admin already exists/,
      );
      expect(await User.countDocuments()).toBe(before);
      expect(await AuditLog.countDocuments({ action: 'staff.seeded' })).toBe(0);
    },
  );

  it('a second run refuses (only the first Super Admin is bootstrapped)', async () => {
    await bootstrapSuperAdmin(parseBootstrapInput(INPUT));
    await expect(
      bootstrapSuperAdmin(parseBootstrapInput({ ...INPUT, email: 'second@example.com' })),
    ).rejects.toThrow(BootstrapError);
    expect(await User.countDocuments({ accountType: 'staff' })).toBe(1);
  });

  it('never promotes a customer: the customer account is left exactly as it was', async () => {
    const id = await accountWithPassword({ accountType: 'customer', email: 'owner@example.com' });
    const before = await User.findById(id).select('+passwordHash').lean();
    await expect(bootstrapSuperAdmin(parseBootstrapInput(INPUT))).rejects.toThrow(
      /already belongs to a customer account/,
    );
    expect(await User.findById(id).select('+passwordHash').lean()).toEqual(before);
    expect(await User.countDocuments()).toBe(1);
  });

  it('never overwrites or elevates an existing staff account', async () => {
    const id = await accountWithPassword({
      email: 'owner@example.com',
      roleSlug: SYSTEM_ROLES.SUPPORT,
    });
    const before = await User.findById(id).select('+passwordHash').lean();
    await expect(bootstrapSuperAdmin(parseBootstrapInput(INPUT))).rejects.toThrow(
      /already belongs to a staff account/,
    );
    expect(await User.findById(id).select('+passwordHash').lean()).toEqual(before);
  });

  it('refuses an email held by a deleted account', async () => {
    await accountWithPassword({ email: 'owner@example.com', status: 'deleted' });
    await expect(bootstrapSuperAdmin(parseBootstrapInput(INPUT))).rejects.toThrow(/\(deleted\)/);
  });

  it('refuses when the super_admin system role does not exist (no roles are created)', async () => {
    await Role.deleteMany({});
    await expect(bootstrapSuperAdmin(parseBootstrapInput(INPUT))).rejects.toThrow(
      /super_admin system role does not exist/,
    );
    expect(await Role.countDocuments()).toBe(0);
    expect(await User.countDocuments()).toBe(0);
  });
});

describe('hidden password prompt', () => {
  const fakeTerminal = () => {
    const input = new PassThrough();
    input.isTTY = true;
    input.raw = [];
    input.setRawMode = (on) => input.raw.push(on);
    const output = new PassThrough();
    let written = '';
    output.on('data', (c) => {
      written += c;
    });
    return { input, output, written: () => written };
  };

  it('never echoes the password and restores the terminal', async () => {
    const t = fakeTerminal();
    const answer = askHidden('Password: ', t);
    t.input.write('secret pass');
    t.input.write('X\u007f'); // typed X, then Backspace
    t.input.write('\r');
    expect(await answer).toBe('secret pass');
    expect(t.written()).toBe('Password: \n');
    expect(t.input.raw).toEqual([true, false]);
  });

  it('Ctrl+C cancels', async () => {
    const t = fakeTerminal();
    const answer = askHidden('Password: ', t);
    t.input.write('abc\u0003');
    await expect(answer).rejects.toBeInstanceOf(PromptCancelled);
    expect(t.written()).not.toContain('abc');
  });
});

describe('CLI safety checks (refused before any connection)', () => {
  const script = fileURLToPath(new URL('../src/scripts/create-super-admin.js', import.meta.url));
  const run = (env, args = []) =>
    spawnSync(process.execPath, [script, ...args], {
      env: { ...process.env, ...env },
      encoding: 'utf8',
      input: '', // not a terminal
      timeout: 30000,
    });
  const LOCAL = 'mongodb://127.0.0.1:27017/shop_local?replicaSet=rs0';

  it.each([
    [
      'Atlas (mongodb+srv)',
      { MONGODB_URI: 'mongodb+srv://user:pw@cluster0.example.mongodb.net/shop' },
      /mongodb\+srv/,
    ],
    [
      'a remote host',
      { MONGODB_URI: 'mongodb://db.example.com:27017/shop' },
      /must be localhost, 127\.0\.0\.1 or ::1/,
    ],
    [
      'a mixed host list',
      { MONGODB_URI: 'mongodb://127.0.0.1:27017,db.example.com:27017/shop' },
      /must be localhost/,
    ],
    // Production configuration is refused by config/env.js itself, or else by the guard.
    [
      'production',
      { MONGODB_URI: LOCAL, NODE_ENV: 'production' },
      /Refusing|Invalid environment configuration/,
    ],
  ])('refuses %s', (_label, env, message) => {
    const result = run({ NODE_ENV: 'development', ...env }, ['--confirm-local-db=shop']);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(message);
    expect(result.stdout).not.toMatch(/Super Admin created/);
    expect(result.stderr).not.toMatch(/pw@|user:pw/); // credentials are never echoed
  });

  it('Atlas with --allow-remote: needs --confirm-db, then still needs an interactive terminal', () => {
    const ATLAS = 'mongodb+srv://user:pw@cluster0.example.mongodb.net/shop_dev?retryWrites=true';
    const unconfirmed = run({ NODE_ENV: 'development', MONGODB_URI: ATLAS }, ['--allow-remote']);
    expect(unconfirmed.status).toBe(1);
    expect(unconfirmed.stderr).toMatch(/REMOTE database "shop_dev".*--confirm-db=shop_dev/);
    expect(unconfirmed.stderr).not.toMatch(/user:pw|pw@/);
    // Confirmed, but piped input: refused before any connection is attempted.
    const piped = run({ NODE_ENV: 'development', MONGODB_URI: ATLAS }, [
      '--allow-remote',
      '--confirm-db=shop_dev',
    ]);
    expect(piped.status).toBe(1);
    expect(piped.stderr).toMatch(/interactive terminal/);
  });

  it('refuses without the database name confirmation', () => {
    const result = run({ NODE_ENV: 'development', MONGODB_URI: LOCAL });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/--confirm-local-db=shop_local/);
  });

  it('refuses a non-interactive terminal (no piped passwords)', () => {
    const result = run({ NODE_ENV: 'development', MONGODB_URI: LOCAL }, [
      '--confirm-local-db=shop_local',
    ]);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/interactive terminal/);
  });

  it('refuses NODE_ENV=test', () => {
    const result = run({ NODE_ENV: 'test' });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/does not run with NODE_ENV=test/);
  });
});

describe('bootstrap target (local by default, remote only by explicit opt-in)', () => {
  const ATLAS = 'mongodb+srv://user:pw@cluster0.example.mongodb.net/shop_dev?retryWrites=true';
  const check = (uri, argv, nodeEnv = 'development') =>
    assertBootstrapTarget({ uri, nodeEnv, argv });

  it('without --allow-remote, Atlas and remote hosts are refused (local guard)', () => {
    expect(() => check(ATLAS, ['--confirm-db=shop_dev'])).toThrow(UnsafeDatabaseError);
    expect(() => check('mongodb://db.example.com/shop', ['--confirm-local-db=shop'])).toThrow(
      /must be localhost/,
    );
    expect(
      check('mongodb://127.0.0.1:27017/shop_local?replicaSet=rs0', [
        '--confirm-local-db=shop_local',
      ]),
    ).toEqual({ database: 'shop_local', hosts: ['127.0.0.1'], remote: false });
  });

  it('with --allow-remote, the database name must be confirmed exactly', () => {
    expect(() => check(ATLAS, ['--allow-remote'])).toThrow(/--confirm-db=shop_dev/);
    expect(() => check(ATLAS, ['--allow-remote', '--confirm-db=shop'])).toThrow(/got "shop"/);
    // --confirm-local-db does not count as a remote confirmation.
    expect(() => check(ATLAS, ['--allow-remote', '--confirm-local-db=shop_dev'])).toThrow(
      UnsafeDatabaseError,
    );
    expect(check(ATLAS, ['--allow-remote', '--confirm-db=shop_dev'])).toEqual({
      database: 'shop_dev',
      hosts: ['cluster0.example.mongodb.net'],
      remote: true,
    });
  });

  it('remote mode still refuses NODE_ENV=test, a URI without a database and non-MongoDB URIs', () => {
    expect(() => check(ATLAS, ['--allow-remote', '--confirm-db=shop_dev'], 'test')).toThrow(
      /NODE_ENV=test/,
    );
    expect(() =>
      check('mongodb+srv://u:p@cluster0.example.mongodb.net/?retryWrites=true', [
        '--allow-remote',
        '--confirm-db=',
      ]),
    ).toThrow(/must name a host and a database/);
    expect(() =>
      check('https://example.com/shop', ['--allow-remote', '--confirm-db=shop']),
    ).toThrow(/not a MongoDB connection string/);
  });

  it('messages never contain the credentials', () => {
    for (const argv of [['--allow-remote'], ['--allow-remote', '--confirm-db=x'], []]) {
      try {
        check(ATLAS, argv);
      } catch (err) {
        expect(err.message).not.toMatch(/user:pw|pw@/);
      }
    }
  });
});
