import { describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS, isKnownPermission } from '../src/constants/permissions.js';
import { SYSTEM_ROLE_PERMISSIONS, SYSTEM_ROLES, hasPermission } from '../src/constants/roles.js';
import { acceptInviteBody, adminLoginBody, loginBody } from '../src/schemas/auth.js';
import { staffInviteBody, staffListQuery, staffUpdateBody } from '../src/schemas/staff.js';
import { emailBody, objectId, paginationQuery, password } from '../src/schemas/common.js';
import { ALL_AUDIT_ACTIONS, isKnownAuditAction } from '../src/constants/audit.js';
import { auditLogListQuery, encodeAuditCursor } from '../src/schemas/audit.js';

describe('emailBody', () => {
  it('normalises the email and rejects unknown keys', () => {
    expect(emailBody.parse({ email: '  Ana@Example.COM ' })).toEqual({ email: 'ana@example.com' });
    expect(emailBody.safeParse({ email: 'nope' }).success).toBe(false);
    expect(emailBody.safeParse({ email: 'a@b.co', extra: 1 }).success).toBe(false);
  });
});

describe('permissions', () => {
  it('uses unique resource:action strings', () => {
    expect(new Set(ALL_PERMISSIONS).size).toBe(ALL_PERMISSIONS.length);
    for (const p of ALL_PERMISSIONS) expect(p).toMatch(/^[a-z]+(?:_[a-z]+)*:[a-z]+$/);
  });

  it('only grants known permissions to system roles', () => {
    for (const perms of Object.values(SYSTEM_ROLE_PERMISSIONS)) {
      for (const p of perms) expect(isKnownPermission(p)).toBe(true);
    }
  });

  it('keeps staff and role management out of the admin role', () => {
    const admin = SYSTEM_ROLE_PERMISSIONS[SYSTEM_ROLES.ADMIN];
    expect(admin).not.toContain('staff:manage');
    expect(admin).not.toContain('role:manage');
  });

  it('settings:update only counts for super_admin and admin, whatever a role lists', () => {
    const p = 'settings:update';
    expect(hasPermission({ role: 'super_admin', permissions: [] }, p)).toBe(true);
    expect(hasPermission({ role: 'admin', permissions: [p] }, p)).toBe(true);
    expect(hasPermission({ role: 'admin', permissions: [] }, p)).toBe(false);
    for (const role of ['support', 'catalog_manager', 'order_manager', 'site_editor', null]) {
      expect(hasPermission({ role, permissions: [p, 'settings:read'] }, p)).toBe(false);
      expect(hasPermission({ role, permissions: [p, 'settings:read'] }, 'settings:read')).toBe(
        true,
      );
    }
  });

  it('hasPermission: super_admin is implicit, others explicit, anonymous denied', () => {
    expect(hasPermission({ role: 'super_admin', permissions: [] }, 'audit:read')).toBe(true);
    const support = { role: 'support', permissions: ['order:read'] };
    expect(hasPermission(support, 'order:read')).toBe(true);
    expect(hasPermission(support, 'order:refund')).toBe(false);
    expect(hasPermission(null, 'order:read')).toBe(false);
  });
});

describe('schemas', () => {
  it('normalises and validates login input, rejecting unknown keys', () => {
    expect(loginBody.parse({ email: '  User@Example.COM ', password: 'x' })).toEqual({
      email: 'user@example.com',
      password: 'x',
    });
    expect(loginBody.safeParse({ email: 'nope', password: '' }).success).toBe(false);
    const extra = loginBody.safeParse({ email: 'a@b.co', password: 'x', role: 'admin' });
    expect(extra.success).toBe(false);
  });

  it('enforces the password length policy', () => {
    expect(password.safeParse('short').success).toBe(false);
    expect(password.safeParse('long enough').success).toBe(true);
  });

  it('validates ObjectIds (rejecting operator objects) and pagination bounds', () => {
    expect(objectId.safeParse('665f1c2b9a1e4b3d2c1a0f9e').success).toBe(true);
    expect(objectId.safeParse({ $gt: '' }).success).toBe(false);
    expect(paginationQuery.parse({})).toEqual({ page: 1, limit: 20 });
    expect(paginationQuery.safeParse({ limit: '101' }).success).toBe(false);
    expect(paginationQuery.safeParse({ page: '1', sort: 'x' }).success).toBe(false);
  });
});

describe('auth and account schemas', () => {
  const valid = {
    name: ' Ada ',
    email: 'Ada@Example.com',
    password: 'correct horse battery',
    confirmPassword: 'correct horse battery',
    acceptTerms: true,
  };

  it('registerBody normalises input and enforces terms, matching passwords and strict keys', async () => {
    const { registerBody } = await import('../src/schemas/auth.js');
    expect(registerBody.parse(valid)).toMatchObject({ name: 'Ada', email: 'ada@example.com' });
    expect(registerBody.safeParse({ ...valid, acceptTerms: false }).success).toBe(false);
    expect(registerBody.safeParse({ ...valid, confirmPassword: 'nope' }).success).toBe(false);
    expect(registerBody.safeParse({ ...valid, role: 'admin' }).success).toBe(false);
  });

  it('rejects common passwords case-insensitively', () => {
    expect(password.safeParse('PassWord123').success).toBe(false);
    expect(password.safeParse('12345678').success).toBe(false);
  });

  it('changePasswordBody requires a different new password', async () => {
    const { changePasswordBody } = await import('../src/schemas/auth.js');
    const same = {
      currentPassword: 'old long phrase',
      newPassword: 'old long phrase',
      confirmPassword: 'old long phrase',
    };
    expect(changePasswordBody.safeParse(same).success).toBe(false);
  });

  it('address and profile schemas', async () => {
    const { addressBody, profileUpdateBody } = await import('../src/schemas/account.js');
    const address = {
      fullName: 'Ada',
      phone: '+1 (555) 010-9999',
      line1: '1 Main St',
      city: 'Springfield',
      state: 'IL',
      postalCode: '62701',
      country: 'us',
    };
    const parsed = addressBody.parse(address);
    expect(parsed.country).toBe('US');
    expect(parsed.line2).toBeUndefined();
    expect(addressBody.safeParse({ ...address, phone: '123' }).success).toBe(false);
    expect(profileUpdateBody.parse({ phone: '' })).toEqual({ phone: null });
    expect(profileUpdateBody.safeParse({ email: 'x@y.z' }).success).toBe(false);
    expect(profileUpdateBody.safeParse({}).success).toBe(false);
  });
});

describe('staff schemas (Phase 2)', () => {
  const id = '0123456789abcdef01234567';
  const pass = 'correct horse battery';

  it('adminLoginBody accepts only email + password', () => {
    expect(adminLoginBody.parse({ email: ' A@B.co ', password: 'x' })).toEqual({
      email: 'a@b.co',
      password: 'x',
    });
    expect(
      adminLoginBody.safeParse({ email: 'a@b.co', password: 'x', rememberMe: true }).success,
    ).toBe(false);
  });

  it('acceptInviteBody applies the password policy and confirmation', () => {
    const token = 'a'.repeat(43);
    expect(
      acceptInviteBody.safeParse({ token, password: pass, confirmPassword: pass }).success,
    ).toBe(true);
    expect(
      acceptInviteBody.safeParse({ token, password: pass, confirmPassword: 'x' }).success,
    ).toBe(false);
    expect(
      acceptInviteBody.safeParse({ token, password: 'password', confirmPassword: 'password' })
        .success,
    ).toBe(false);
  });

  it('staffInviteBody is strict and normalises the email', () => {
    expect(staffInviteBody.parse({ name: ' Ana ', email: 'Ana@X.io', roleId: id })).toEqual({
      name: 'Ana',
      email: 'ana@x.io',
      roleId: id,
    });
    expect(
      staffInviteBody.safeParse({ name: 'A', email: 'a@x.io', roleId: id, status: 'active' })
        .success,
    ).toBe(false);
  });

  it('staffUpdateBody needs a change and only allows active/suspended', () => {
    expect(staffUpdateBody.safeParse({}).success).toBe(false);
    expect(staffUpdateBody.safeParse({ status: 'suspended' }).success).toBe(true);
    for (const status of ['invited', 'deleted']) {
      expect(staffUpdateBody.safeParse({ status }).success).toBe(false);
    }
    expect(staffUpdateBody.safeParse({ roleId: 'nope' }).success).toBe(false);
  });

  it('staffListQuery whitelists filters', () => {
    expect(staffListQuery.parse({ status: 'invited', q: ' ana ' })).toMatchObject({
      page: 1,
      status: 'invited',
      q: 'ana',
    });
    expect(staffListQuery.safeParse({ sort: 'email' }).success).toBe(false);
    expect(staffListQuery.safeParse({ status: 'deleted' }).success).toBe(false);
  });
});

describe('audit catalogue and schemas (Phase 2)', () => {
  it('uses unique <entity>.<verb> action names', () => {
    expect(new Set(ALL_AUDIT_ACTIONS).size).toBe(ALL_AUDIT_ACTIONS.length);
    for (const action of ALL_AUDIT_ACTIONS) expect(action).toMatch(/^[a-z]+\.[a-z_]+$/);
    expect(isKnownAuditAction('staff.invited')).toBe(true);
    expect(isKnownAuditAction('staff.teleported')).toBe(false);
  });

  it('applies defaults and coerces dates', () => {
    const parsed = auditLogListQuery.parse({ from: '2026-01-01T00:00:00Z' });
    expect(parsed.limit).toBe(20);
    expect(parsed.from).toBeInstanceOf(Date);
  });

  it('round-trips a cursor and rejects tampered ones', () => {
    const createdAt = new Date('2026-03-01T12:34:56.789Z');
    const id = '0123456789abcdef01234567';
    const { cursor } = auditLogListQuery.parse({ cursor: encodeAuditCursor({ createdAt, id }) });
    expect(cursor).toEqual({ createdAt, id });
    for (const bad of ['', '***', btoa('1:xyz'), btoa('abc:0123456789abcdef01234567')]) {
      expect(auditLogListQuery.safeParse({ cursor: bad }).success).toBe(false);
    }
  });

  it('is strict and checks dependent filters', () => {
    expect(auditLogListQuery.safeParse({ page: 1 }).success).toBe(false);
    expect(auditLogListQuery.safeParse({ targetId: '0123456789abcdef01234567' }).success).toBe(
      false,
    );
    expect(
      auditLogListQuery.safeParse({ from: '2026-01-02T00:00:00Z', to: '2026-01-01T00:00:00Z' })
        .success,
    ).toBe(false);
  });
});
