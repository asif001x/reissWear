import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS, PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { createStore } from '../../app/store.js';
import Can from '../../components/common/Can.jsx';
import { usePermissions } from '../../hooks/usePermissions.js';
import {
  apiError,
  callsTo,
  customerUser,
  mockApi,
  renderRoute,
  signedInAs,
} from '../../test/renderRoute.jsx';
import {
  apiPage,
  pageMeta,
  sessionAs,
  signedInStaff,
  staffUser,
  staffWith,
} from './test/fixtures.js';
import { assignRoleBlocker, manageStaffBlocker } from './staffRules.js';

function Probe({ check }) {
  const permissions = usePermissions();
  return <p>{String(check(permissions))}</p>;
}

const renderWith = (user, ui) =>
  render(<Provider store={createStore(user ? signedInAs(user) : undefined)}>{ui}</Provider>);

describe('usePermissions and <Can>', () => {
  it('uses the shared hasPermission rule: Super Admin has every permission', () => {
    renderWith(staffUser({ permissions: [] }), <Probe check={({ can }) => can(P.ORDER_REFUND)} />);
    expect(screen.getByText('true')).toBeInTheDocument();
  });

  it('staff get exactly their permissions; canAll / canAny', () => {
    const user = staffWith([P.ROLE_READ, P.STAFF_MANAGE]);
    renderWith(
      user,
      <>
        <Probe check={({ canAll }) => canAll([P.ROLE_READ, P.STAFF_MANAGE])} />
        <Probe check={({ canAll }) => canAll([P.ROLE_READ, P.ROLE_MANAGE])} />
        <Probe check={({ canAny }) => canAny([P.ROLE_MANAGE, P.STAFF_MANAGE])} />
      </>,
    );
    expect(screen.getAllByText(/true|false/).map((n) => n.textContent)).toEqual([
      'true',
      'false',
      'true',
    ]);
  });

  it('customers and anonymous visitors have no admin permission, even with forged fields', () => {
    const forged = customerUser({ role: 'super_admin', permissions: ALL_PERMISSIONS });
    renderWith(forged, <Probe check={({ can }) => can(P.STAFF_MANAGE)} />);
    expect(screen.getByText('false')).toBeInTheDocument();
  });

  it('<Can> renders children or the fallback', () => {
    renderWith(
      staffWith([P.ROLE_READ]),
      <>
        <Can permission={P.ROLE_READ}>visible</Can>
        <Can permission={P.ROLE_MANAGE} fallback={<span>hidden</span>}>
          secret
        </Can>
      </>,
    );
    expect(screen.getByText('visible')).toBeInTheDocument();
    expect(screen.getByText('hidden')).toBeInTheDocument();
    expect(screen.queryByText('secret')).not.toBeInTheDocument();
  });
});

describe('client guard mirrors (UI only)', () => {
  const support = { slug: 'support', permissions: [P.ORDER_READ] };
  const superRole = { slug: 'super_admin', permissions: ALL_PERMISSIONS };

  it('assigning a role', () => {
    const manager = staffWith([P.STAFF_MANAGE, P.ORDER_READ]);
    expect(assignRoleBlocker(manager, support)).toBeNull();
    expect(assignRoleBlocker(manager, superRole)).toMatch(/Only a Super Admin/);
    expect(assignRoleBlocker(staffWith([P.STAFF_MANAGE]), support)).toMatch(
      /permissions you do not have/,
    );
    expect(assignRoleBlocker(staffUser(), superRole)).toBeNull();
  });

  it('managing a staff member', () => {
    const me = staffWith([P.STAFF_MANAGE, P.ORDER_READ]);
    expect(manageStaffBlocker(me, { id: me.id }, null)).toMatch(/your own account/);
    expect(manageStaffBlocker(me, { id: 'x', role: { slug: 'super_admin' } }, null)).toMatch(
      /Only a Super Admin/,
    );
    expect(manageStaffBlocker(me, { id: 'x', role: { slug: 'support' } }, support)).toBeNull();
    expect(
      manageStaffBlocker(
        me,
        { id: 'x', role: { slug: 'admin' } },
        { permissions: [P.ORDER_REFUND] },
      ),
    ).toMatch(/permissions you do not have/);
  });
});

describe('permission-aware navigation and pages', () => {
  const navLinks = () =>
    within(screen.getByRole('navigation', { name: 'Admin' }))
      .getAllByRole('link')
      .map((link) => link.textContent);

  it.each([
    [[], ['Dashboard']],
    [[P.STAFF_MANAGE], ['Dashboard', 'Staff']],
    [
      [P.ROLE_READ, P.AUDIT_READ],
      ['Dashboard', 'Roles & permissions', 'Audit log'],
    ],
    [
      [P.CATEGORY_READ, P.BRAND_READ],
      ['Dashboard', 'Categories', 'Brands'],
    ],
    [
      [P.ORDER_READ, P.SHIPPING_READ],
      ['Dashboard', 'Orders', 'Shipping'],
    ],
    [[P.SETTINGS_READ], ['Dashboard', 'Settings']],
  ])('permissions %j → %j', async (permissions, expected) => {
    const user = staffWith(permissions);
    mockApi({
      ...sessionAs(user),
      'GET /admin/staff': () => apiPage([], pageMeta(0)),
      'GET /admin/audit-logs': () =>
        apiPage([], { limit: 5, hasNextPage: false, nextCursor: null }),
    });
    renderRoute('/admin', { preloadedState: signedInStaff(user) });
    await screen.findByRole('heading', { name: 'Dashboard' });
    expect(navLinks()).toEqual(expected);
  });

  it('Super Admin sees every section and the dashboard shows real counts', async () => {
    const user = staffUser();
    mockApi({
      ...sessionAs(user),
      'GET /admin/staff': (config) =>
        apiPage([], pageMeta({ active: 3, invited: 1, suspended: 0 }[config.params.status])),
      'GET /admin/audit-logs': () =>
        apiPage([], { limit: 5, hasNextPage: false, nextCursor: null }),
    });
    renderRoute('/admin', { preloadedState: signedInStaff(user) });
    await screen.findByRole('heading', { name: 'Dashboard' });
    expect(navLinks()).toEqual([
      'Dashboard',
      'Orders',
      'Payments',
      'Products',
      'Categories',
      'Brands',
      'Inventory',
      'Shipping',
      'Payment methods',
      'Newsletter',
      'Staff',
      'Roles & permissions',
      'Audit log',
      'Settings',
    ]);
    expect(await screen.findByText('3')).toBeInTheDocument();
    expect(screen.getByText('Full access to every admin area.')).toBeInTheDocument();
    expect(await screen.findByText('No activity has been recorded yet.')).toBeInTheDocument();
    // Future modules are labelled, never filled with invented numbers.
    expect(screen.getAllByText('Not available yet (a later phase).').length).toBeGreaterThan(0);
  });

  it('staff without permissions get a dashboard with no admin areas, and no data requests', async () => {
    const user = staffWith([]);
    const api = mockApi(sessionAs(user));
    renderRoute('/admin', { preloadedState: signedInStaff(user) });
    expect(await screen.findByText(/does not include any admin areas yet/)).toBeInTheDocument();
    expect(callsTo(api, 'GET /admin/staff')).toHaveLength(0);
    expect(callsTo(api, 'GET /admin/audit-logs')).toHaveLength(0);
  });

  it('a direct visit to a page without permission shows the access state', async () => {
    const user = staffWith([]);
    mockApi(sessionAs(user));
    renderRoute('/admin/roles', { preloadedState: signedInStaff(user) });
    expect(await screen.findByText("You don't have access")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the dashboard' })).toHaveAttribute(
      'href',
      '/admin',
    );
  });

  it('"Reload my permissions" asks the API for the current session again', async () => {
    const userEv = userEvent.setup();
    const user = staffWith([P.STAFF_MANAGE]);
    const api = mockApi({
      ...sessionAs(user),
      'GET /admin/staff': () =>
        apiError(403, 'FORBIDDEN', 'You do not have permission to perform this action'),
    });
    renderRoute('/admin/staff', { preloadedState: signedInStaff(user) });
    await userEv.click(await screen.findByRole('button', { name: 'Reload my permissions' }));
    await expect.poll(() => callsTo(api, 'GET /auth/session').length).toBeGreaterThan(1);
  });

  it('unknown admin pages show the admin not-found page inside the layout', async () => {
    const user = staffWith([]);
    mockApi(sessionAs(user));
    renderRoute('/admin/customers', { preloadedState: signedInStaff(user) });
    expect(await screen.findByText('Page not found')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Admin' })).toBeInTheDocument();
  });

  it('the mobile navigation opens in a dialog and closes after navigating', async () => {
    const userEv = userEvent.setup();
    const user = staffWith([P.STAFF_MANAGE]);
    mockApi({ ...sessionAs(user), 'GET /admin/staff': () => apiPage([], pageMeta(0)) });
    const { router } = renderRoute('/admin', { preloadedState: signedInStaff(user) });
    await userEv.click(await screen.findByRole('button', { name: 'Open navigation' }));
    const dialog = screen.getByRole('dialog', { name: 'Navigation' });
    await userEv.click(within(dialog).getByRole('link', { name: 'Staff' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/staff'));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Navigation' })).not.toBeInTheDocument(),
    );
    expect(await screen.findByText('No staff yet', {}, { timeout: 3000 })).toBeInTheDocument();
  });

  it('the sidebar can be collapsed; the labels stay available to screen readers', async () => {
    const userEv = userEvent.setup();
    const user = staffWith([]);
    mockApi(sessionAs(user));
    renderRoute('/admin', { preloadedState: signedInStaff(user) });
    const toggle = await screen.findByRole('button', { name: 'Collapse sidebar' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await userEv.click(toggle);
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(navLinks()).toEqual(['Dashboard']);
    window.localStorage.clear();
  });
});
