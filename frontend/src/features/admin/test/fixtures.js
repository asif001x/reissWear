import { ALL_PERMISSIONS, PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLE_PERMISSIONS } from '@shop/shared/constants/roles';
import { apiResponse, sessionResponse, signedInAs } from '../../../test/renderRoute.jsx';

// TEST FIXTURES only. Shapes follow docs/API_DOCUMENTATION.md §10 (staff, role, auditLog).

export const staffUser = (overrides = {}) => ({
  id: 'c0000000000000000000000a',
  name: 'Grace Hopper',
  email: 'grace@example.com',
  phone: null,
  accountType: 'staff',
  emailVerified: true,
  marketingOptIn: false,
  createdAt: '2026-11-01T00:00:00.000Z',
  role: 'super_admin',
  roleName: 'Super Admin',
  permissions: [...ALL_PERMISSIONS],
  ...overrides,
});

/** A staff member with a custom role holding exactly `permissions`. */
export const staffWith = (permissions, overrides = {}) =>
  staffUser({ role: 'custom_role', roleName: 'Custom Role', permissions, ...overrides });

export const signedInStaff = (user = staffUser()) => signedInAs(user);

/** Session endpoint answering as `user` (what the app asks on start). */
export const sessionAs = (user) => ({ 'GET /auth/session': () => sessionResponse(user) });

/** A list response: `data` is the array, `meta` the pagination. */
export const apiPage = (items, meta) => ({
  status: 200,
  headers: {},
  data: { success: true, data: items, meta },
});

export const pageMeta = (total, { page = 1, limit = 20 } = {}) => ({
  page,
  limit,
  total,
  totalPages: Math.ceil(total / limit),
  hasNextPage: page * limit < total,
});

const role = (id, slug, name, permissions, extra = {}) => ({
  id,
  name,
  slug,
  description: `${name} description`,
  permissions: [...permissions],
  isSystem: true,
  editable: slug !== 'super_admin',
  deletable: false,
  staffCount: 1,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-02T00:00:00.000Z',
  ...extra,
});

export const ROLES = {
  superAdmin: role('f00000000000000000000001', 'super_admin', 'Super Admin', ALL_PERMISSIONS),
  admin: role('f00000000000000000000002', 'admin', 'Admin', SYSTEM_ROLE_PERMISSIONS.admin),
  support: role('f00000000000000000000003', 'support', 'Support', SYSTEM_ROLE_PERMISSIONS.support),
  editor: role('f00000000000000000000004', 'editor', 'Editor', [P.PRODUCT_READ, P.PRODUCT_UPDATE], {
    isSystem: false,
    deletable: true,
    staffCount: 0,
  }),
};
export const ROLE_LIST = Object.values(ROLES);

export const rolesHandler = () => () =>
  apiPage(ROLE_LIST, pageMeta(ROLE_LIST.length, { limit: 100 }));

export const staffMember = (overrides = {}) => ({
  id: 'b00000000000000000000001',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  status: 'active',
  role: { id: ROLES.support.id, name: 'Support', slug: 'support' },
  lastLoginAt: '2026-11-20T10:00:00.000Z',
  invitation: null,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-02T00:00:00.000Z',
  ...overrides,
});

export const invitedMember = (overrides = {}) =>
  staffMember({
    id: 'b00000000000000000000002',
    name: 'New Person',
    email: 'new@example.com',
    status: 'invited',
    lastLoginAt: null,
    invitation: { expiresAt: '2026-12-01T00:00:00.000Z', expired: false },
    ...overrides,
  });

export const auditEntry = (overrides = {}) => ({
  id: 'a00000000000000000000001',
  action: 'staff.role_changed',
  outcome: 'success',
  actor: {
    id: 'c0000000000000000000000a',
    type: 'staff',
    email: 'grace@example.com',
    role: 'super_admin',
  },
  target: { type: 'staff', id: 'b00000000000000000000001' },
  metadata: {
    before: { role: { id: ROLES.support.id, slug: 'support' } },
    after: { role: { id: ROLES.admin.id, slug: 'admin' } },
    revokedSessions: 1,
  },
  ipAddress: '203.0.113.9',
  userAgent: 'Vitest',
  requestId: 'req-1',
  createdAt: '2026-11-20T10:00:00.000Z',
  ...overrides,
});

export { apiResponse };
