import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { AuditLog } from '../src/modules/audit/auditLog.model.js';
import { Category } from '../src/modules/categories/category.model.js';
import { InventoryMovement } from '../src/modules/inventory/inventoryMovement.model.js';
import { Product } from '../src/modules/products/product.model.js';
import { Role } from '../src/modules/roles/role.model.js';
import { seedSystemRoles, systemRoleDrift } from '../src/modules/roles/roles.service.js';
import { ShippingMethod } from '../src/modules/shipping/shippingMethod.model.js';
import { User } from '../src/modules/users/user.model.js';
import {
  UnsafeDatabaseError,
  assertLocalDevDatabase,
  confirmedDatabase,
  uriHosts,
} from '../src/scripts/localDatabaseGuard.js';
import { SeedError, parseSuperAdminConfig, runSeed } from '../src/scripts/seedDatabase.js';
import {
  DEV_PRODUCTS,
  DEV_SHIPPING_METHODS,
  parseDevPassword,
  runDevSeed,
} from '../src/scripts/seedDevData.js';
import { browser, createTestApp } from './helpers/testClient.js';
import { useTestDatabase } from './helpers/testDb.js';

// In-memory replica set only (useTestDatabase): nothing here reads backend/.env or reaches a
// real database. The guard is tested as a pure function; the CLI test uses NODE_ENV=test,
// which it must refuse before loading any configuration.

useTestDatabase();

const LOCAL = 'mongodb://127.0.0.1:27017/mern_ecommerce_dev?replicaSet=rs0';
const guard = (overrides = {}) =>
  assertLocalDevDatabase({
    uri: LOCAL,
    nodeEnv: 'development',
    confirm: 'mern_ecommerce_dev',
    ...overrides,
  });

describe('local database guard (seed:dev)', () => {
  it('accepts a local development database whose name was confirmed', () => {
    expect(guard()).toEqual({ database: 'mern_ecommerce_dev', hosts: ['127.0.0.1'] });
    expect(guard({ uri: 'mongodb://localhost:27018/mern_ecommerce_dev' }).hosts).toEqual([
      'localhost',
    ]);
    expect(guard({ uri: 'mongodb://[::1]:27017/mern_ecommerce_dev' }).hosts).toEqual(['::1']);
  });

  it.each([
    ['production', { nodeEnv: 'production' }],
    ['test', { nodeEnv: 'test' }],
    ['an Atlas/SRV URI', { uri: 'mongodb+srv://u:p@cluster0.example.net/mern_ecommerce_dev' }],
    ['a remote host', { uri: 'mongodb://db.example.com:27017/mern_ecommerce_dev' }],
    [
      'a host that only starts with localhost',
      { uri: 'mongodb://localhost.evil.test/mern_ecommerce_dev' },
    ],
    [
      'one remote host in a seed list',
      { uri: 'mongodb://localhost,db.example.com/mern_ecommerce_dev' },
    ],
    [
      '"@localhost" hidden in the password',
      { uri: 'mongodb://u:p@localhost@db.example.com/mern_ecommerce_dev' },
    ],
    [
      '"localhost" only in the query',
      { uri: 'mongodb://db.example.com/mern_ecommerce_dev?x=@localhost' },
    ],
    ['no database name', { uri: 'mongodb://localhost:27017/', confirm: '' }],
    ['no confirmation', { confirm: null }],
    ['a confirmation for another database', { confirm: 'mern_ecommerce' }],
  ])('refuses %s', (_label, overrides) => {
    expect(() => guard(overrides)).toThrow(UnsafeDatabaseError);
  });

  it('never puts credentials in its messages', () => {
    const uri = 'mongodb+srv://admin:s3cretPassw0rd@cluster0.example.net/shop';
    expect(() => guard({ uri })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('s3cret') }),
    );
    expect(() => guard({ uri: 'mongodb://admin:s3cretPassw0rd@db.example.com/shop' })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('s3cret') }),
    );
  });

  it('parses hosts and the confirmation flag', () => {
    expect(uriHosts('mongodb://u:p@A.example.com:1,b.example.com/db')).toEqual([
      'a.example.com',
      'b.example.com',
    ]);
    expect(confirmedDatabase(['--x', '--confirm-local-db=shop_dev'])).toBe('shop_dev');
    expect(confirmedDatabase([])).toBeNull();
  });

  it('the CLI refuses NODE_ENV=test before loading any configuration', () => {
    const script = fileURLToPath(new URL('../src/scripts/seed-dev.js', import.meta.url));
    const run = spawnSync(process.execPath, [script, '--confirm-local-db=shop_test'], {
      env: { ...process.env, NODE_ENV: 'test' },
      encoding: 'utf8',
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('Refusing to seed: NODE_ENV=test');
  });
});

describe('development data (runDevSeed)', () => {
  const app = createTestApp();
  const DEV_PASSWORD = 'local dev passphrase 42';

  const seedAdmin = () =>
    runSeed({
      superAdmin: parseSuperAdminConfig({
        SEED_SUPER_ADMIN_EMAIL: 'owner@example.test',
        SEED_SUPER_ADMIN_PASSWORD: 'seed only passphrase 42',
      }),
    });

  it('needs an active super admin first and then changes nothing', async () => {
    await seedSystemRoles();
    await expect(runDevSeed({ password: null })).rejects.toThrow(SeedError);
    expect(await Product.countDocuments()).toBe(0);
  });

  it('validates SEED_DEV_PASSWORD with the registration policy', () => {
    expect(parseDevPassword(undefined)).toBeNull();
    expect(parseDevPassword(DEV_PASSWORD)).toBe(DEV_PASSWORD);
    expect(() => parseDevPassword('short')).toThrow(SeedError);
    expect(() => parseDevPassword('short')).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('short') }),
    );
  });

  it('creates a sellable catalogue through the admin services, idempotently', async () => {
    await seedAdmin();
    const first = await runDevSeed({ password: null });
    expect(first.created).toHaveLength(4 + 1 + DEV_PRODUCTS.length + DEV_SHIPPING_METHODS.length);
    expect(await User.countDocuments({ accountType: 'customer' })).toBe(0);

    // Public storefront: the four active products, never the draft.
    const list = await request(app).get('/api/v1/products?limit=24');
    expect(list.status).toBe(200);
    const slugs = list.body.data.map((p) => p.slug).sort();
    expect(slugs).toEqual(
      DEV_PRODUCTS.filter((p) => !p.draft)
        .map((p) => p.slug)
        .sort(),
    );
    expect((await request(app).get('/api/v1/products/dev-unreleased-jacket')).status).toBe(404);

    // Opening stock is recorded as movements; images went through the upload pipeline.
    const tee = await Product.findOne({ slug: 'dev-organic-cotton-tee' }).lean();
    expect(tee.variants).toHaveLength(6);
    expect(tee.images[0].url).toMatch(/\.webp$/);
    const totalUnits = DEV_PRODUCTS.flatMap((p) => p.variants).reduce((s, v) => s + v.stock, 0);
    const movements = await InventoryMovement.find({ reason: 'initial' }).lean();
    expect(movements.reduce((s, m) => s + m.delta, 0)).toBe(totalUnits);
    expect(await ShippingMethod.countDocuments({ status: 'active' })).toBe(3);
    // Top-level categories have an image (the home page shows only those as tiles).
    expect((await Category.findOne({ slug: 'dev-apparel' }).lean()).image.url).toMatch(/\.webp$/);

    // Audited with the super admin as actor, like changes made in the admin.
    const actions = await AuditLog.distinct('action', { actorType: 'staff' });
    expect(actions).toEqual(
      expect.arrayContaining(['category.created', 'product.created', 'shipping.method_created']),
    );

    // Second run: everything exists, nothing is created or changed.
    const before = await Product.findOne({ slug: 'dev-canvas-tote' }).lean();
    const second = await runDevSeed({ password: null });
    expect(second.created).toEqual([]);
    expect(second.existing).toHaveLength(first.created.length);
    expect(await Product.findOne({ slug: 'dev-canvas-tote' }).lean()).toEqual(before);
  });

  it('with SEED_DEV_PASSWORD: verified customers and one staff account per role can sign in and check out', async () => {
    await seedAdmin();
    const report = await runDevSeed({ password: DEV_PASSWORD });
    expect(report.created.filter((c) => c.startsWith('account'))).toHaveLength(5);

    const support = await User.findOne({ email: 'support@example.test' }).populate('role').lean();
    expect(support).toMatchObject({ accountType: 'staff', role: { slug: SYSTEM_ROLES.SUPPORT } });

    const customer = browser(app);
    const login = await customer.post('/api/v1/auth/login', {
      email: 'customer.a@example.test',
      password: DEV_PASSWORD,
    });
    expect(login.status).toBe(200);
    expect(
      (
        await customer.post('/api/v1/cart/items', {
          slug: 'dev-canvas-tote',
          sku: 'DEV-TOTE',
          quantity: 2,
        })
      ).status,
    ).toBe(200);
    const [address] = (await customer.get('/api/v1/account/addresses')).body.data.addresses;
    const quote = await customer.post('/api/v1/checkout/quote', {
      address: { addressId: address.id },
      shippingMethod: 'dev-uk-courier',
    });
    expect(quote.status).toBe(200);
    expect(quote.body.data.quote.totals).toMatchObject({
      subtotal: 180000,
      shippingTotal: 250000,
      grandTotal: 430000,
    });

    // Existing accounts are reported, never overwritten (password unchanged).
    const again = await runDevSeed({ password: 'another passphrase 99' });
    expect(again.created).toEqual([]);
    expect(
      (
        await browser(app).post('/api/v1/auth/login', {
          email: 'customer.a@example.test',
          password: DEV_PASSWORD,
        })
      ).status,
    ).toBe(200);
  });
});

describe('system role drift report (roles:report)', () => {
  it('reports a support role seeded before Phase 7 and changes nothing', async () => {
    await seedSystemRoles();
    expect((await systemRoleDrift()).every((r) => !r.missing.length && !r.extra.length)).toBe(true);

    // Simulate the pre-Phase-7 support role: order:update instead of order:note.
    await Role.updateOne(
      { slug: SYSTEM_ROLES.SUPPORT },
      { $set: { permissions: [P.ORDER_READ, P.ORDER_UPDATE, P.CUSTOMER_READ, P.DASHBOARD_READ] } },
    );
    const before = await Role.findOne({ slug: SYSTEM_ROLES.SUPPORT }).lean();
    const drift = await systemRoleDrift();
    const support = drift.find((r) => r.slug === SYSTEM_ROLES.SUPPORT);
    expect(support.extra).toEqual([P.ORDER_UPDATE]);
    expect(support.missing).toContain(P.ORDER_NOTE);

    // Re-seeding keeps the edit (by design), and the report never writes.
    await seedSystemRoles();
    expect((await Role.findOne({ slug: SYSTEM_ROLES.SUPPORT }).lean()).permissions).toEqual(
      before.permissions,
    );
  });
});
