import { beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { AuditLog } from '../../audit/auditLog.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';

useTestDatabase();
const app = createTestApp();
const PATH = '/api/v1/admin/shipping-methods';

let admin;
beforeEach(async () => {
  await seedSystemRoles();
  admin = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.ADMIN });
});

const standard = (extra = {}) => ({ code: 'standard', name: 'Standard', fee: 500, ...extra });

describe('shipping methods (admin)', () => {
  it('creates, lists and edits methods, with audit entries', async () => {
    const created = await admin.post(
      PATH,
      standard({
        countries: ['us', 'GB'],
        freeOverAmount: 10000,
        estimatedDaysMin: 2,
        estimatedDaysMax: 4,
      }),
    );
    expect(created.status).toBe(201);
    const method = created.body.data.method;
    expect(method).toMatchObject({
      code: 'standard',
      fee: 500,
      countries: ['US', 'GB'],
      status: 'active',
    });

    const edited = await admin.patch(`${PATH}/${method.id}`, { fee: 700, status: 'inactive' });
    expect(edited.body.data.method).toMatchObject({ fee: 700, status: 'inactive' });
    expect((await admin.get(PATH)).body.data.methods).toHaveLength(1);
    const audit = await AuditLog.find({ targetType: 'shipping_method' })
      .sort({ createdAt: 1 })
      .lean();
    expect(audit.map((a) => a.action)).toEqual([
      'shipping.method_created',
      'shipping.method_updated',
    ]);
    expect(audit[1].metadata).toMatchObject({
      changed: ['fee', 'status'],
      before: { fee: 500 },
      after: { fee: 700 },
    });
  });

  it('validates input and keeps codes unique', async () => {
    await admin.post(PATH, standard());
    const dup = await admin.post(PATH, standard({ name: 'Other' }));
    expect([dup.status, dup.body.error.code]).toEqual([409, 'DUPLICATE_RESOURCE']);
    for (const body of [
      standard({ code: 'Bad Code' }),
      standard({ fee: 9.99 }),
      standard({ fee: -1 }),
      standard({ countries: ['USA'] }),
      standard({ estimatedDaysMin: 5, estimatedDaysMax: 2 }),
      standard({ code: 'x2', createdBy: 'me' }),
    ]) {
      expect((await admin.post(PATH, body)).status, JSON.stringify(body)).toBe(400);
    }
    const id = (await admin.get(PATH)).body.data.methods[0].id;
    expect(
      (await admin.patch(`${PATH}/${id}`, { estimatedDaysMin: 9, estimatedDaysMax: 1 })).status,
    ).toBe(400);
    expect((await admin.patch(`${PATH}/${'a'.repeat(24)}`, { fee: 1 })).status).toBe(404);
  });

  it('order managers can read but not change methods; others cannot read', async () => {
    const manager = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.ORDER_MANAGER });
    const catalog = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.CATALOG_MANAGER });
    expect((await manager.get(PATH)).status).toBe(200);
    expect((await manager.post(PATH, standard())).status).toBe(403);
    expect((await catalog.get(PATH)).status).toBe(403);
  });
});
