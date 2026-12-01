import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import {
  apiError,
  apiResponse,
  callsTo,
  mockApi,
  renderRoute,
} from '../../../test/renderRoute.jsx';
import {
  ROLES,
  apiPage,
  invitedMember,
  pageMeta,
  rolesHandler,
  sessionAs,
  signedInStaff,
  staffMember,
  staffUser,
  staffWith,
} from '../test/fixtures.js';

const owner = staffUser();
const LIST = '/admin/staff';
const DETAIL = (id) => `/admin/staff/${id}`;

function renderAt(path, handlers, user = owner) {
  const api = mockApi({ ...sessionAs(user), 'GET /admin/roles': rolesHandler(), ...handlers });
  return { api, ...renderRoute(path, { preloadedState: signedInStaff(user) }) };
}

describe('staff list', () => {
  it('lists staff with role and status from GET /admin/staff', async () => {
    const { api } = renderAt(LIST, {
      [`GET ${LIST}`]: () =>
        apiPage(
          [staffMember(), invitedMember({ invitation: { expiresAt: null, expired: true } })],
          pageMeta(2),
        ),
    });
    const table = await screen.findByRole('table', { name: 'Staff members' });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(within(rows[1]).getByRole('link', { name: 'Ada Lovelace' })).toHaveAttribute(
      'href',
      '/admin/staff/b00000000000000000000001',
    );
    expect(within(rows[1]).getByText('Support')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Active')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Invitation pending')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Link expired')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Never')).toBeInTheDocument();
    expect(screen.getByText('2 staff · Page 1 of 1')).toBeInTheDocument();
    expect(callsTo(api, `GET ${LIST}`)[0].params).toEqual({ page: 1, limit: 20 });
  });

  it('search, status and role filters go to the URL and the API; a new filter resets the page', async () => {
    const user = userEvent.setup();
    const { api, router } = renderAt(`${LIST}?page=2`, {
      [`GET ${LIST}`]: () => apiPage([staffMember()], pageMeta(30, { page: 2 })),
    });
    await screen.findByRole('table', { name: 'Staff members' });
    expect(callsTo(api, `GET ${LIST}`).at(-1).params).toMatchObject({ page: 2 });

    await user.type(screen.getByLabelText('Search'), 'ada');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(router.state.location.search).toBe('?q=ada'));
    await user.selectOptions(screen.getByLabelText('Status'), 'suspended');
    await user.selectOptions(screen.getByLabelText('Role'), ROLES.support.id);
    await waitFor(() =>
      expect(callsTo(api, `GET ${LIST}`).at(-1).params).toEqual({
        page: 1,
        limit: 20,
        q: 'ada',
        status: 'suspended',
        roleId: ROLES.support.id,
      }),
    );

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
  });

  it('paginates with links that keep the filters', async () => {
    const user = userEvent.setup();
    const { api, router } = renderAt(`${LIST}?status=active`, {
      [`GET ${LIST}`]: (config) =>
        apiPage([staffMember()], pageMeta(45, { page: config.params.page })),
    });
    await screen.findByText('45 staff · Page 1 of 3');
    await user.click(screen.getByRole('link', { name: /Next/ }));
    await screen.findByText('45 staff · Page 2 of 3');
    expect(router.state.location.search).toBe('?status=active&page=2');
    expect(callsTo(api, `GET ${LIST}`).at(-1).params).toMatchObject({ page: 2, status: 'active' });
  });

  it('empty, filtered-empty, loading and error states', async () => {
    const user = userEvent.setup();
    let fail = true;
    renderAt(LIST, {
      [`GET ${LIST}`]: () =>
        fail ? apiError(500, 'INTERNAL_ERROR', 'Something went wrong') : apiPage([], pageMeta(0)),
    });
    expect(screen.getByRole('status')).toBeInTheDocument(); // loading (session or list)
    expect(await screen.findByText('Could not load staff')).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No staff yet')).toBeInTheDocument();
  });

  it('shows the no-match state when filters are active', async () => {
    renderAt(`${LIST}?q=zzz`, { [`GET ${LIST}`]: () => apiPage([], pageMeta(0)) });
    expect(await screen.findByText('No staff match these filters')).toBeInTheDocument();
  });

  it('is refused without staff:manage, and sends no request', async () => {
    const { api } = renderAt(LIST, {}, staffWith([P.ROLE_READ]));
    expect(await screen.findByText("You don't have access")).toBeInTheDocument();
    expect(callsTo(api, `GET ${LIST}`)).toHaveLength(0);
  });

  it('a 403 from the API shows the access state', async () => {
    renderAt(LIST, {
      [`GET ${LIST}`]: () => apiError(403, 'FORBIDDEN', 'You do not have permission'),
    });
    expect(await screen.findByText("You don't have access")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload my permissions' })).toBeInTheDocument();
  });
});

describe('invite staff', () => {
  const openInvite = async (user) => {
    await user.click(await screen.findByRole('button', { name: 'Invite staff' }));
    return screen.findByRole('dialog', { name: 'Invite staff' });
  };

  it('validates, sends POST /admin/staff and confirms', async () => {
    const user = userEvent.setup();
    const { api } = renderAt(LIST, {
      [`GET ${LIST}`]: () => apiPage([], pageMeta(0)),
      [`POST ${LIST}`]: () => apiResponse({ staff: invitedMember() }, { status: 201 }),
    });
    const dialog = await openInvite(user);
    expect(within(dialog).getByLabelText('Full name')).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    expect(await within(dialog).findByText('Enter a valid email address')).toBeInTheDocument();
    expect(within(dialog).getByText('Choose a role')).toBeInTheDocument();
    expect(callsTo(api, `POST ${LIST}`)).toHaveLength(0);

    await user.type(within(dialog).getByLabelText('Full name'), 'New Person');
    await user.type(within(dialog).getByLabelText('Email'), 'New@Example.com');
    await user.selectOptions(within(dialog).getByLabelText('Role'), ROLES.support.id);
    await user.click(within(dialog).getByRole('button', { name: 'Send invitation' }));

    expect(await screen.findByText('Invitation sent to new@example.com.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(callsTo(api, `POST ${LIST}`)[0].data).toEqual({
      name: 'New Person',
      email: 'new@example.com',
      roleId: ROLES.support.id,
    });
  });

  it('shows an email conflict next to the email field', async () => {
    const user = userEvent.setup();
    renderAt(LIST, {
      [`GET ${LIST}`]: () => apiPage([], pageMeta(0)),
      [`POST ${LIST}`]: () => apiError(409, 'EMAIL_IN_USE', 'in use'),
    });
    const dialog = await openInvite(user);
    await user.type(within(dialog).getByLabelText('Full name'), 'New Person');
    await user.type(within(dialog).getByLabelText('Email'), 'taken@example.com');
    await user.selectOptions(within(dialog).getByLabelText('Role'), ROLES.support.id);
    await user.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    await waitFor(() =>
      expect(within(dialog).getByLabelText('Email')).toHaveAccessibleDescription(
        'This email address is already used by an account.',
      ),
    );
  });

  it.each([
    ['ESCALATION_FORBIDDEN', 403, 'You cannot grant permissions that you do not have'],
    [
      'EMAIL_NOT_CONFIGURED',
      503,
      'Email sending is not configured on the server, so no invitation was created.',
    ],
  ])('shows %s above the form', async (code, status, text) => {
    const user = userEvent.setup();
    renderAt(LIST, {
      [`GET ${LIST}`]: () => apiPage([], pageMeta(0)),
      [`POST ${LIST}`]: () =>
        apiError(status, code, 'You cannot grant permissions that you do not have'),
    });
    const dialog = await openInvite(user);
    await user.type(within(dialog).getByLabelText('Full name'), 'New Person');
    await user.type(within(dialog).getByLabelText('Email'), 'x@example.com');
    await user.selectOptions(within(dialog).getByLabelText('Role'), ROLES.support.id);
    await user.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(text);
  });

  it('roles the user may not assign are disabled (Super Admin for non-super admins)', async () => {
    const user = userEvent.setup();
    const manager = staffWith([P.STAFF_MANAGE, P.ROLE_READ, ...ROLES.support.permissions]);
    renderAt(LIST, { [`GET ${LIST}`]: () => apiPage([], pageMeta(0)) }, manager);
    const dialog = await openInvite(user);
    const select = within(dialog).getByLabelText('Role');
    expect(within(select).getByRole('option', { name: /Super Admin/ })).toBeDisabled();
    expect(within(select).getByRole('option', { name: /^Admin/ })).toBeDisabled();
    expect(within(select).getByRole('option', { name: 'Support' })).toBeEnabled();
  });

  it('without role:read, explains that a role cannot be chosen', async () => {
    const user = userEvent.setup();
    const manager = staffWith([P.STAFF_MANAGE]);
    const { api } = renderAt(LIST, { [`GET ${LIST}`]: () => apiPage([], pageMeta(0)) }, manager);
    const dialog = await openInvite(user);
    expect(within(dialog).getByText('Roles are not available')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Send invitation' })).toBeDisabled();
    expect(callsTo(api, 'GET /admin/roles')).toHaveLength(0);
  });
});

describe('staff details and actions', () => {
  const member = staffMember();
  const path = DETAIL(member.id);

  it('shows details, status, role and activity links', async () => {
    renderAt(path, { [`GET ${path}`]: () => apiResponse({ staff: member }) });
    expect(await screen.findByRole('heading', { name: 'Ada Lovelace' })).toBeInTheDocument();
    expect(screen.getAllByText('Active').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Events about this staff member' })).toHaveAttribute(
      'href',
      `/admin/audit-logs?targetType=staff&targetId=${member.id}`,
    );
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent('Staff');
  });

  it('changes the role after confirmation', async () => {
    const user = userEvent.setup();
    const { api } = renderAt(path, {
      [`GET ${path}`]: () => apiResponse({ staff: member }),
      [`PATCH ${path}`]: () =>
        apiResponse({
          staff: { ...member, role: { id: ROLES.admin.id, name: 'Admin', slug: 'admin' } },
        }),
    });
    await user.selectOptions(await screen.findByLabelText('New role'), ROLES.admin.id);
    await user.click(screen.getByRole('button', { name: 'Change role' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Change role?' });
    expect(within(dialog).getByText(/signed out on every device/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Change role' }));
    expect(await screen.findByText('Ada Lovelace now has the Admin role.')).toBeInTheDocument();
    expect(callsTo(api, `PATCH ${path}`)[0].data).toEqual({ roleId: ROLES.admin.id });
  });

  it('suspends after confirmation and shows server refusals in the dialog', async () => {
    const user = userEvent.setup();
    let refuse = true;
    const { api } = renderAt(path, {
      [`GET ${path}`]: () => apiResponse({ staff: member }),
      [`PATCH ${path}`]: () =>
        refuse
          ? apiError(
              409,
              'LAST_SUPER_ADMIN',
              'The last active Super Admin cannot be demoted, suspended or removed',
            )
          : apiResponse({ staff: { ...member, status: 'suspended' } }),
    });
    await user.click(await screen.findByRole('button', { name: 'Suspend account' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Suspend this account?' });
    await user.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('last active Super Admin');
    refuse = false;
    await user.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    expect(await screen.findByText('Ada Lovelace was suspended.')).toBeInTheDocument();
    expect(callsTo(api, `PATCH ${path}`).at(-1).data).toEqual({ status: 'suspended' });
  });

  it('reactivates a suspended account', async () => {
    const user = userEvent.setup();
    const suspended = staffMember({ status: 'suspended' });
    const { api } = renderAt(path, {
      [`GET ${path}`]: () => apiResponse({ staff: suspended }),
      [`PATCH ${path}`]: () => apiResponse({ staff: member }),
    });
    await user.click(await screen.findByRole('button', { name: 'Reactivate account' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Reactivate this account?' });
    await user.click(within(dialog).getByRole('button', { name: 'Reactivate' }));
    await screen.findByText('Ada Lovelace can sign in again.');
    expect(callsTo(api, `PATCH ${path}`)[0].data).toEqual({ status: 'active' });
  });

  it('removes a staff member and returns to the list', async () => {
    const user = userEvent.setup();
    const { api, router } = renderAt(path, {
      [`GET ${path}`]: () => apiResponse({ staff: member }),
      [`DELETE ${path}`]: () => ({ status: 204, headers: {}, data: '' }),
      [`GET ${LIST}`]: () => apiPage([], pageMeta(0)),
    });
    await user.click(await screen.findByRole('button', { name: 'Remove' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove this staff member?' });
    expect(within(dialog).getByText(/cannot be undone/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Remove staff member' }));
    expect(await screen.findByText('Ada Lovelace was removed.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin/staff');
    expect(callsTo(api, `DELETE ${path}`)).toHaveLength(1);
  });

  it('pending invitation: resend, cancel wording, no suspend', async () => {
    const user = userEvent.setup();
    const invited = invitedMember();
    const invitedPath = DETAIL(invited.id);
    const { api } = renderAt(invitedPath, {
      [`GET ${invitedPath}`]: () => apiResponse({ staff: invited }),
      [`POST ${invitedPath}/resend-invite`]: () => apiResponse({ staff: invited }),
    });
    await screen.findByRole('heading', { name: 'New Person' });
    expect(screen.queryByRole('button', { name: 'Suspend account' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Resend invitation' }));
    expect(
      await screen.findByText('A new invitation was sent to new@example.com.'),
    ).toBeInTheDocument();
    expect(callsTo(api, `POST ${invitedPath}/resend-invite`)).toHaveLength(1);

    await user.click(screen.getAllByRole('button', { name: 'Cancel invitation' })[0]);
    const dialog = await screen.findByRole('alertdialog', { name: 'Cancel this invitation?' });
    expect(within(dialog).getByText(/can be invited again/)).toBeInTheDocument();
  });

  it('explains an expired invitation', async () => {
    const invited = invitedMember({
      invitation: { expiresAt: '2026-01-01T00:00:00.000Z', expired: true },
    });
    renderAt(DETAIL(invited.id), {
      [`GET ${DETAIL(invited.id)}`]: () => apiResponse({ staff: invited }),
    });
    expect(await screen.findByText('The invitation link has expired')).toBeInTheDocument();
  });

  it('a resend failure is reported', async () => {
    const user = userEvent.setup();
    const invited = invitedMember();
    renderAt(DETAIL(invited.id), {
      [`GET ${DETAIL(invited.id)}`]: () => apiResponse({ staff: invited }),
      [`POST ${DETAIL(invited.id)}/resend-invite`]: () =>
        apiError(
          409,
          'STAFF_STATE_CONFLICT',
          'This staff member has already accepted their invitation',
        ),
    });
    await user.click(await screen.findByRole('button', { name: 'Resend invitation' }));
    expect(
      await screen.findByText('This staff member has already accepted their invitation'),
    ).toBeInTheDocument();
  });

  it('your own account: every action is disabled with the reason', async () => {
    const self = staffMember({ id: owner.id, name: owner.name, email: owner.email });
    renderAt(DETAIL(owner.id), { [`GET ${DETAIL(owner.id)}`]: () => apiResponse({ staff: self }) });
    expect(
      await screen.findByText(/You cannot change or remove your own account/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Suspend account' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Change role' })).toBeDisabled();
    expect(screen.getByText('You')).toBeInTheDocument();
  });

  it('a Super Admin cannot be managed by someone who is not one', async () => {
    const manager = staffWith([P.STAFF_MANAGE, P.ROLE_READ]);
    const boss = staffMember({
      role: { id: ROLES.superAdmin.id, name: 'Super Admin', slug: 'super_admin' },
    });
    renderAt(path, { [`GET ${path}`]: () => apiResponse({ staff: boss }) }, manager);
    expect(
      await screen.findByText(/Only a Super Admin can manage a Super Admin/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Suspend account' })).toBeDisabled();
  });

  it('unknown staff id: not-found state', async () => {
    renderAt(path, {
      [`GET ${path}`]: () => apiError(404, 'STAFF_NOT_FOUND', 'Staff member not found'),
    });
    expect(await screen.findByText('Staff member not found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to staff' })).toBeInTheDocument();
  });
});
