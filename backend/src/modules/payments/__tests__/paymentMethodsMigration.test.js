import { describe, expect, it } from 'vitest';
import { AuditLog } from '../../audit/auditLog.model.js';
import { PaymentMethod } from '../paymentMethod.model.js';
import { PaymentSubmission } from '../paymentSubmission.model.js';
import { migratePaymentMethodDefaults, seedPaymentMethods } from '../paymentMethods.service.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';

// `npm run payments:migrate`: databases seeded before the current defaults (bKash and Nagad
// were inactive, SSLCommerz was a "manual" method) are reconciled without losing anything.

useTestDatabase();

/** The state an earlier seed left, with admin edits on top. */
async function legacyDatabase({ sslStatus = 'inactive' } = {}) {
  await PaymentMethod.insertMany([
    { code: 'cod', kind: 'cash_on_delivery', displayName: 'Cash on delivery', status: 'active' },
    {
      code: 'bkash',
      kind: 'manual',
      displayName: 'bKash (shop)',
      instructions: 'Our own bKash instructions',
      accountNumber: '01711-111111',
      accountType: 'merchant',
      status: 'inactive',
      sortOrder: 1,
    },
    { code: 'nagad', kind: 'manual', displayName: 'Nagad', status: 'inactive', sortOrder: 2 },
    {
      code: 'sslcommerz',
      kind: 'manual',
      displayName: 'SSLCommerz (manual)',
      instructions: 'Legacy manual instructions',
      accountNumber: '0999',
      status: sslStatus,
      sortOrder: 3,
    },
  ]);
}

const byCode = async () =>
  Object.fromEntries((await PaymentMethod.find({}).lean()).map((m) => [m.code, m]));

describe('payment method defaults migration', () => {
  it('dry run reports the changes and writes nothing', async () => {
    await legacyDatabase();
    const before = await byCode();
    const report = await migratePaymentMethodDefaults();
    expect(report.changes).toEqual(
      expect.arrayContaining([
        {
          code: 'sslcommerz',
          before: { kind: 'manual', provider: null, status: 'inactive' },
          after: { kind: 'gateway', provider: 'sslcommerz', status: 'inactive' },
        },
        { code: 'bkash', before: { status: 'inactive' }, after: { status: 'active' } },
        { code: 'nagad', before: { status: 'inactive' }, after: { status: 'active' } },
      ]),
    );
    expect(report.notes.join(' ')).toMatch(/Nagad: no receiving account number/);
    expect(await byCode()).toEqual(before);
    expect(await AuditLog.countDocuments({})).toBe(0);
  });

  it('apply: bKash/Nagad enabled, SSLCommerz a disabled gateway; accounts and texts kept; audited', async () => {
    await legacyDatabase({ sslStatus: 'active' });
    const report = await migratePaymentMethodDefaults({ apply: true });
    expect(report.changes.map((c) => c.code).sort()).toEqual(['bkash', 'nagad', 'sslcommerz']);

    const m = await byCode();
    expect(m.bkash).toMatchObject({
      status: 'active',
      kind: 'manual',
      displayName: 'bKash (shop)',
      instructions: 'Our own bKash instructions',
      accountNumber: '01711-111111',
      accountType: 'merchant',
    });
    expect(m.nagad.status).toBe('active');
    // An enabled "manual SSLCommerz" is switched off: it must not look like a working gateway.
    expect(m.sslcommerz).toMatchObject({
      kind: 'gateway',
      provider: 'sslcommerz',
      status: 'inactive',
      instructions: 'Legacy manual instructions',
      accountNumber: '0999',
    });
    expect(m.cod.status).toBe('active');

    const entries = await AuditLog.find({}).lean();
    expect(entries.every((e) => e.actorType === 'system' && e.actor === null)).toBe(true);
    expect(entries.map((e) => [e.action, e.metadata.code]).sort()).toEqual(
      [
        ['payment.method_status_changed', 'bkash'],
        ['payment.method_status_changed', 'nagad'],
        ['payment.method_status_changed', 'sslcommerz'],
        ['payment.method_updated', 'sslcommerz'],
      ].sort(),
    );
    expect(entries.every((e) => e.metadata.reason === 'payment_method_defaults')).toBe(true);

    // Idempotent.
    const again = await migratePaymentMethodDefaults({ apply: true });
    expect(again.changes).toEqual([]);
    expect(await AuditLog.countDocuments({})).toBe(entries.length);
  });

  it('inserts missing defaults, keeps open SSLCommerz submissions and never deletes', async () => {
    await PaymentMethod.create({
      code: 'sslcommerz',
      kind: 'manual',
      displayName: 'SSLCommerz (manual)',
      accountNumber: '0999',
      status: 'active',
    });
    await PaymentSubmission.collection.insertOne({
      method: { code: 'sslcommerz', displayName: 'SSLCommerz (manual)' },
      status: 'submitted',
      amount: 5500,
      currency: 'BDT',
    });
    const dry = await migratePaymentMethodDefaults();
    expect(dry.missing.sort()).toEqual(['bkash', 'cod', 'nagad']);
    expect(dry.notes.join(' ')).toMatch(/1 open SSLCommerz \(manual\) submission/);

    const report = await migratePaymentMethodDefaults({ apply: true });
    expect(report.inserted.sort()).toEqual(['bkash', 'cod', 'nagad']);
    const m = await byCode();
    expect(Object.keys(m).sort()).toEqual(['bkash', 'cod', 'nagad', 'sslcommerz']);
    expect(m.bkash.status).toBe('active');
    expect(m.sslcommerz).toMatchObject({ kind: 'gateway', status: 'inactive' });
    expect(await PaymentSubmission.countDocuments({ status: 'submitted' })).toBe(1);
  });

  it('a fresh seed already matches the defaults', async () => {
    await seedPaymentMethods();
    const report = await migratePaymentMethodDefaults({ apply: true });
    expect(report).toMatchObject({ changes: [], inserted: [], missing: [] });
  });
});
