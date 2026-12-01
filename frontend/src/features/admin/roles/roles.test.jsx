import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS, PERMISSIONS as P } from '@shop/shared/constants/permissions';
import {
  apiError,
  apiResponse,
  callsTo,
  mockApi,
  renderRoute,
} from '../../../test/renderRoute.jsx';
import {
  ROLES,
  rolesHandler,
  sessionAs,
  signedInStaff,
  staffUser,
  staffWith,
} from '../test/fixtures.js';

const owner = staffUser();
const reader = staffWith([P.ROLE_READ]);

function renderAt(path, handlers = {}, user = owner) {
  const api = mockApi({ ...sessionAs(user), 'GET /admin/roles': rolesHandler(), ...handlers });
  return { api, ...renderRoute(path, { preloadedState: signedInStaff(user) }) };
}

const roleDetail = (role) => ({
  [`GET /admin/roles/${role.id}`]: () => apiResponse({ role }),
});

describe('roles list', () => {
  it('lists system and custom roles with permission and staff counts', async () => {
    renderAt('/admin/roles');
    const table = await screen.findByRole('table', { name: 'Roles' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(4);
    const superRow = rows[0];
    expect(within(superRow).getByRole('link', { name: 'Super Admin' })).toBeInTheDocument();
    expect(within(superRow).getByText('System')).toBeInTheDocument();
    expect(within(superRow).getByText(`All (${ALL_PERMISSIONS.length})`)).toBeInTheDocument();
    const editorRow = rows[3];
    expect(within(editorRow).getByText('Custom')).toBeInTheDocument();
    expect(within(editorRow).getByText(`2 of ${ALL_PERMISSIONS.length}`)).toBeInTheDocument();
    expect(within(editorRow).getByText('0')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New role' })).toHaveAttribute(
      'href',
      '/admin/roles/new',
    );
  });

  it('read-only staff see roles but no create, edit or delete controls', async () => {
    renderAt('/admin/roles', roleDetail(ROLES.editor), reader);
    await screen.findByRole('table', { name: 'Roles' });
    expect(screen.queryByRole('link', { name: 'New role' })).not.toBeInTheDocument();
  });

  it('read-only role detail has no edit or delete', async () => {
    renderAt(`/admin/roles/${ROLES.editor.id}`, roleDetail(ROLES.editor), reader);
    await screen.findByRole('heading', { name: 'Editor' });
    expect(screen.queryByRole('button', { name: 'Edit role' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    // Permissions are shown read-only.
    expect(screen.getByRole('checkbox', { name: /Edit products/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Edit products/ })).toBeDisabled();
  });

  it('loading and error states', async () => {
    const user = userEvent.setup();
    let fail = true;
    renderAt('/admin/roles', {
      'GET /admin/roles': () =>
        fail ? apiError(503, 'NOT_READY', 'Service unavailable') : rolesHandler()(),
    });
    expect(await screen.findByText('Could not load roles')).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('table', { name: 'Roles' })).toBeInTheDocument();
  });

  it('is refused without role:read', async () => {
    const { api } = renderAt('/admin/roles', {}, staffWith([P.STAFF_MANAGE]));
    expect(await screen.findByText("You don't have access")).toBeInTheDocument();
    expect(callsTo(api, 'GET /admin/roles')).toHaveLength(0);
  });
});

describe('create role', () => {
  const created = {
    ...ROLES.editor,
    id: 'f00000000000000000000009',
    name: 'Content Team',
    slug: 'content_team',
  };

  it('validates, selects permissions (also by group) and sends POST /admin/roles', async () => {
    const user = userEvent.setup();
    const { api, router } = renderAt('/admin/roles/new', {
      'POST /admin/roles': () => apiResponse({ role: created }, { status: 201 }),
      ...roleDetail(created),
    });
    await user.click(await screen.findByRole('button', { name: 'Create role' }));
    expect(await screen.findByText('Role name must be at least 2 characters')).toBeInTheDocument();
    expect(callsTo(api, 'POST /admin/roles')).toHaveLength(0);

    await user.type(screen.getByLabelText('Name'), 'Content Team');
    await user.type(screen.getByLabelText('Description'), 'Writes copy');
    await user.click(screen.getByRole('checkbox', { name: 'All Products permissions' }));
    await user.click(screen.getByRole('checkbox', { name: /View brands/ }));
    expect(screen.getByText('5 permissions selected')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /Delete products/ }));
    expect(screen.getByRole('checkbox', { name: 'All Products permissions' })).toHaveProperty(
      'indeterminate',
      true,
    );
    await user.click(screen.getByRole('button', { name: 'Create role' }));

    expect(await screen.findByText('Role "Content Team" created.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/admin/roles/${created.id}`);
    expect(callsTo(api, 'POST /admin/roles')[0].data).toEqual({
      name: 'Content Team',
      description: 'Writes copy',
      permissions: [P.PRODUCT_READ, P.PRODUCT_CREATE, P.PRODUCT_UPDATE, P.BRAND_READ],
    });
  });

  it('changing store settings cannot be given to a new role (Super Admin and Admin only)', async () => {
    renderAt('/admin/roles/new');
    const update = await screen.findByRole('checkbox', { name: /Change store settings/ });
    expect(update).toBeDisabled();
    expect(update.closest('label')).toHaveTextContent(
      'Only the Super Admin and Admin roles can have this.',
    );
    expect(
      screen.getByRole('checkbox', { name: /View store settings|settings:read/ }),
    ).toBeEnabled();
  });

  it('permissions the user does not hold cannot be selected', async () => {
    const manager = staffWith([P.ROLE_READ, P.ROLE_MANAGE, P.PRODUCT_READ]);
    renderAt('/admin/roles/new', {}, manager);
    expect(await screen.findByRole('checkbox', { name: /View products/ })).toBeEnabled();
    expect(screen.getByRole('checkbox', { name: /Edit products/ })).toBeDisabled();
    expect(
      screen.getByRole('checkbox', { name: /Invite staff, change their role/ }),
    ).toBeDisabled();
  });

  it('a taken name is shown on the name field; an escalation lists the permissions', async () => {
    const user = userEvent.setup();
    let response = apiError(409, 'DUPLICATE_RESOURCE', 'Resource already exists');
    renderAt('/admin/roles/new', { 'POST /admin/roles': () => response });
    await user.type(await screen.findByLabelText('Name'), 'Editor');
    await user.click(screen.getByRole('button', { name: 'Create role' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Name')).toHaveAccessibleDescription(
        'A role with this name already exists.',
      ),
    );

    response = apiError(
      403,
      'ESCALATION_FORBIDDEN',
      'You cannot grant permissions that you do not have',
      [{ path: 'body.permissions', message: 'order:refund' }],
    );
    await user.clear(screen.getByLabelText('Name'));
    await user.type(screen.getByLabelText('Name'), 'Refunds');
    await user.click(screen.getByRole('button', { name: 'Create role' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('You cannot grant permissions that you do not have');
    expect(alert).toHaveTextContent('Orders: Refund');
  });

  it('is refused without role:manage', async () => {
    renderAt('/admin/roles/new', {}, reader);
    expect(await screen.findByText("You don't have access")).toBeInTheDocument();
  });
});

describe('edit role', () => {
  it('sends only the changed fields and refreshes the session', async () => {
    const user = userEvent.setup();
    const { api } = renderAt(`/admin/roles/${ROLES.editor.id}`, {
      ...roleDetail(ROLES.editor),
      [`PATCH /admin/roles/${ROLES.editor.id}`]: () =>
        apiResponse({ role: { ...ROLES.editor, description: 'New text' } }),
    });
    await user.click(await screen.findByRole('button', { name: 'Edit role' }));
    const description = screen.getByLabelText('Description');
    await user.clear(description);
    await user.type(description, 'New text');
    await user.click(screen.getByRole('checkbox', { name: /View categories/ }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Role "Editor" updated.')).toBeInTheDocument();
    expect(callsTo(api, `PATCH /admin/roles/${ROLES.editor.id}`)[0].data).toEqual({
      description: 'New text',
      permissions: [P.PRODUCT_READ, P.PRODUCT_UPDATE, P.CATEGORY_READ],
    });
    // Own permissions may have changed: the session (with permissions) is fetched again.
    await waitFor(() => expect(callsTo(api, 'GET /auth/session').length).toBeGreaterThan(1));
  });

  it('saving without changes sends nothing', async () => {
    const user = userEvent.setup();
    const { api } = renderAt(`/admin/roles/${ROLES.editor.id}`, roleDetail(ROLES.editor));
    await user.click(await screen.findByRole('button', { name: 'Edit role' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByRole('button', { name: 'Edit role' });
    expect(callsTo(api, `PATCH /admin/roles/${ROLES.editor.id}`)).toHaveLength(0);
  });

  it('system roles: name is read-only and never sent', async () => {
    const user = userEvent.setup();
    const { api } = renderAt(`/admin/roles/${ROLES.support.id}`, {
      ...roleDetail(ROLES.support),
      [`PATCH /admin/roles/${ROLES.support.id}`]: () => apiResponse({ role: ROLES.support }),
    });
    expect(await screen.findByText(/cannot be renamed or deleted/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit role' }));
    expect(screen.getByLabelText('Name')).toHaveAttribute('readonly');
    await user.type(screen.getByLabelText('Description'), '!');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Role "Support" updated.');
    expect(callsTo(api, `PATCH /admin/roles/${ROLES.support.id}`)[0].data).toEqual({
      description: 'Support description!',
    });
  });

  it('only the Admin role can keep store settings; other roles cannot add it', async () => {
    const user = userEvent.setup();
    renderAt(`/admin/roles/${ROLES.admin.id}`, roleDetail(ROLES.admin));
    await user.click(await screen.findByRole('button', { name: 'Edit role' }));
    const onAdmin = screen.getByRole('checkbox', { name: /Change store settings/ });
    expect(onAdmin).toBeChecked();
    expect(onAdmin).toBeEnabled();
  });

  it('a non-admin role cannot add store settings, but can drop it if it has it', async () => {
    const user = userEvent.setup();
    const legacy = {
      ...ROLES.support,
      permissions: [...ROLES.support.permissions, P.SETTINGS_UPDATE],
    };
    renderAt(`/admin/roles/${ROLES.support.id}`, roleDetail(legacy));
    await user.click(await screen.findByRole('button', { name: 'Edit role' }));
    const box = screen.getByRole('checkbox', { name: /Change store settings/ });
    expect(box).toBeChecked();
    await user.click(box);
    expect(box).not.toBeChecked();
    expect(box).toBeDisabled(); // cannot be put back
  });

  it('Super Admin: cannot be edited or deleted', async () => {
    renderAt(`/admin/roles/${ROLES.superAdmin.id}`, roleDetail(ROLES.superAdmin));
    expect(await screen.findByText('The Super Admin role cannot be changed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit role' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(screen.getByText(`${ALL_PERMISSIONS.length} permissions selected`)).toBeInTheDocument();
  });

  it('a server refusal is shown above the form', async () => {
    const user = userEvent.setup();
    renderAt(`/admin/roles/${ROLES.editor.id}`, {
      ...roleDetail(ROLES.editor),
      [`PATCH /admin/roles/${ROLES.editor.id}`]: () =>
        apiError(403, 'SYSTEM_ROLE_PROTECTED', 'System roles cannot be renamed'),
    });
    await user.click(await screen.findByRole('button', { name: 'Edit role' }));
    await user.type(screen.getByLabelText('Description'), '!');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('System roles cannot be renamed');
  });
});

describe('delete role', () => {
  it('deletes an unassigned custom role after confirmation', async () => {
    const user = userEvent.setup();
    const { api, router } = renderAt(`/admin/roles/${ROLES.editor.id}`, {
      ...roleDetail(ROLES.editor),
      [`DELETE /admin/roles/${ROLES.editor.id}`]: () => ({ status: 204, headers: {}, data: '' }),
    });
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete "Editor"?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete role' }));
    expect(await screen.findByText('Role "Editor" deleted.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin/roles');
    expect(callsTo(api, `DELETE /admin/roles/${ROLES.editor.id}`)).toHaveLength(1);
  });

  it('a role assigned to staff cannot be deleted', async () => {
    const assigned = { ...ROLES.editor, staffCount: 2 };
    renderAt(`/admin/roles/${assigned.id}`, roleDetail(assigned));
    expect(await screen.findByRole('button', { name: 'Delete' })).toBeDisabled();
    expect(screen.getByText(/assigned to 2 staff members/)).toBeInTheDocument();
  });

  it('shows ROLE_IN_USE from the server in the dialog', async () => {
    const user = userEvent.setup();
    renderAt(`/admin/roles/${ROLES.editor.id}`, {
      ...roleDetail(ROLES.editor),
      [`DELETE /admin/roles/${ROLES.editor.id}`]: () =>
        apiError(
          409,
          'ROLE_IN_USE',
          'This role is assigned to staff. Give them another role first.',
        ),
    });
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete role' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('assigned to staff');
  });

  it('unknown role: not-found state', async () => {
    renderAt(`/admin/roles/${ROLES.editor.id}`, {
      [`GET /admin/roles/${ROLES.editor.id}`]: () =>
        apiError(404, 'ROLE_NOT_FOUND', 'Role not found'),
    });
    expect(await screen.findByText('Role not found')).toBeInTheDocument();
  });
});
