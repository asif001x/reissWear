import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { authorize } from '../src/middleware/authorize.js';
import { requireStaff } from '../src/middleware/requireStaff.js';
import { recordAccessDenied } from '../src/modules/audit/audit.service.js';

// Unit tests without a database: the audit write is checked as a call (the route tests check
// the real entries).
vi.mock('../src/modules/audit/audit.service.js', () => ({ recordAccessDenied: vi.fn() }));

const run = async (middleware, user) => {
  let passed = false;
  try {
    await middleware({ user, method: 'GET', baseUrl: '/api/v1/admin', path: '/x' }, {}, () => {
      passed = true;
    });
  } catch (err) {
    return err;
  }
  return passed ? 'next' : 'nothing';
};

beforeEach(() => vi.mocked(recordAccessDenied).mockClear());

describe('authorize()', () => {
  it('fails at startup when no permission or an unknown one is declared', () => {
    expect(() => authorize()).toThrow(/at least one permission/);
    expect(() => authorize('product:fly')).toThrow(/unknown permission/);
    expect(authorize(P.ROLE_READ).requiredPermissions).toEqual([P.ROLE_READ]);
  });

  it('requires every listed permission, for staff only', async () => {
    const both = authorize(P.ORDER_READ, P.ORDER_REFUND);
    const staff = (permissions, role = 'custom') => ({ accountType: 'staff', role, permissions });
    expect(await run(both, staff([P.ORDER_READ, P.ORDER_REFUND]))).toBe('next');
    expect((await run(both, staff([P.ORDER_READ]))).status).toBe(403);
    expect(await run(both, staff([], 'super_admin'))).toBe('next');
    // A customer object shaped like staff is still refused.
    expect(
      (
        await run(both, {
          accountType: 'customer',
          role: 'super_admin',
          permissions: [P.ORDER_READ],
        })
      ).status,
    ).toBe(403);
    expect((await run(both, undefined)).status).toBe(401);
  });

  it('records a refused staff member (not customers or anonymous callers), without ids', async () => {
    const both = authorize(P.ORDER_READ, P.ORDER_REFUND);
    await run(both, {
      id: 'a1',
      accountType: 'staff',
      role: 'custom',
      permissions: [P.ORDER_READ],
    });
    expect(recordAccessDenied).toHaveBeenCalledTimes(1);
    const [key, entry] = vi.mocked(recordAccessDenied).mock.calls[0];
    expect(key).toContain('a1');
    expect(entry).toMatchObject({
      action: 'access.permission_denied',
      outcome: 'denied',
      metadata: {
        method: 'GET',
        requiredPermissions: [P.ORDER_READ, P.ORDER_REFUND],
        missingPermissions: [P.ORDER_REFUND],
      },
    });
    await run(both, { id: 'c1', accountType: 'customer' });
    await run(both, undefined);
    await run(both, { id: 'a2', accountType: 'staff', role: 'super_admin', permissions: [] });
    expect(recordAccessDenied).toHaveBeenCalledTimes(1);
  });
});

describe('requireStaff', () => {
  it('admits staff with a role; refuses customers, role-less staff and anonymous requests', async () => {
    expect(
      await run(requireStaff, { accountType: 'staff', role: 'support', permissions: [] }),
    ).toBe('next');
    expect(
      (await run(requireStaff, { accountType: 'staff', role: null, permissions: [] })).status,
    ).toBe(403);
    expect((await run(requireStaff, { accountType: 'customer' })).status).toBe(403);
    expect((await run(requireStaff, undefined)).status).toBe(401);
    // The customer and the role-less staff member were recorded; the anonymous request was not.
    expect(vi.mocked(recordAccessDenied).mock.calls.map(([, e]) => e.metadata.reason)).toEqual([
      'no_role',
      'not_staff',
    ]);
  });
});
