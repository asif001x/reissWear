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
  apiPage,
  auditEntry,
  sessionAs,
  signedInStaff,
  staffUser,
  staffWith,
} from '../test/fixtures.js';
import { toAuditQuery, validateAuditFilters } from './auditFilters.js';

const owner = staffUser();
const LIST = 'GET /admin/audit-logs';
const cursorMeta = (nextCursor) => ({ limit: 25, hasNextPage: Boolean(nextCursor), nextCursor });

function renderAt(path, handlers = {}, user = owner) {
  const api = mockApi({ ...sessionAs(user), ...handlers });
  return { api, ...renderRoute(path, { preloadedState: signedInStaff(user) }) };
}

describe('audit log list', () => {
  it('shows readable events with actor, target and outcome', async () => {
    renderAt('/admin/audit-logs', {
      [LIST]: () =>
        apiPage(
          [
            auditEntry(),
            auditEntry({
              id: 'a00000000000000000000002',
              action: 'auth.admin_login_failed',
              outcome: 'failure',
              actor: { id: null, type: 'anonymous', email: null, role: null },
              metadata: { reason: 'wrong_password' },
            }),
          ],
          cursorMeta(null),
        ),
    });
    const table = await screen.findByRole('table', { name: 'Audit log entries' });
    const [, first, second] = within(table).getAllByRole('row');
    expect(within(first).getByRole('link', { name: 'Staff role changed' })).toHaveAttribute(
      'href',
      '/admin/audit-logs/a00000000000000000000001',
    );
    expect(within(first).getByText('grace@example.com')).toBeInTheDocument();
    expect(within(first).getByText('Success')).toBeInTheDocument();
    expect(within(first).getByRole('link', { name: 'b00000000000000000000001' })).toHaveAttribute(
      'href',
      '/admin/staff/b00000000000000000000001',
    );
    expect(within(second).getByText('Staff sign-in failed')).toBeInTheDocument();
    expect(within(second).getAllByText('Not signed in').length).toBeGreaterThan(0);
    expect(within(second).getByText('Failed')).toBeInTheDocument();
  });

  it('applies filters to the URL and the API query', async () => {
    const user = userEvent.setup();
    const { api, router } = renderAt('/admin/audit-logs', {
      [LIST]: () => apiPage([auditEntry()], cursorMeta(null)),
    });
    await screen.findByRole('table', { name: 'Audit log entries' });
    expect(callsTo(api, LIST)[0].params).toEqual({ limit: 25 });

    await user.selectOptions(screen.getByLabelText('Event'), 'staff.suspended');
    await user.selectOptions(screen.getByLabelText('Outcome'), 'denied');
    await user.type(screen.getByLabelText('Actor email'), 'Boss@Example.com');
    await user.selectOptions(screen.getByLabelText('Target type'), 'staff');
    await user.type(screen.getByLabelText('Target id'), 'b00000000000000000000001');
    await user.type(screen.getByLabelText('From'), '2026-11-01');
    await user.type(screen.getByLabelText('To'), '2026-11-30');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));

    await waitFor(() => expect(router.state.location.search).toContain('action=staff.suspended'));
    const params = callsTo(api, LIST).at(-1).params;
    expect(params).toMatchObject({
      limit: 25,
      action: 'staff.suspended',
      outcome: 'denied',
      actorEmail: 'boss@example.com',
      targetType: 'staff',
      targetId: 'b00000000000000000000001',
    });
    expect(new Date(params.from).getDate()).toBe(1);
    expect(new Date(params.to).getDate()).toBe(30);
    expect(params.from < params.to).toBe(true);
  });

  it('invalid filters are explained and not sent', async () => {
    const user = userEvent.setup();
    const { api } = renderAt('/admin/audit-logs', { [LIST]: () => apiPage([], cursorMeta(null)) });
    await screen.findByText('No events yet');
    const before = callsTo(api, LIST).length;
    await user.type(screen.getByLabelText('Target id'), 'not-an-id');
    await user.type(screen.getByLabelText('Actor email'), 'nope');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(screen.getByLabelText('Target id')).toHaveAccessibleDescription(
      'Enter a 24-character id',
    );
    expect(screen.getByLabelText('Actor email')).toHaveAccessibleDescription(
      'Enter a full email address',
    );
    expect(callsTo(api, LIST)).toHaveLength(before);
  });

  it('pages with the cursor: older, then back', async () => {
    const user = userEvent.setup();
    const { api, router } = renderAt('/admin/audit-logs', {
      [LIST]: (config) =>
        config.params.cursor
          ? apiPage(
              [auditEntry({ id: 'a00000000000000000000009', action: 'role.created' })],
              cursorMeta(null),
            )
          : apiPage([auditEntry()], cursorMeta('CURSOR1')),
    });
    await screen.findByRole('link', { name: 'Staff role changed' });
    await user.click(screen.getByRole('button', { name: /Older/ }));
    expect(await screen.findByRole('link', { name: 'Role created' })).toBeInTheDocument();
    expect(router.state.location.search).toBe('?cursor=CURSOR1');
    expect(callsTo(api, LIST).at(-1).params).toEqual({ limit: 25, cursor: 'CURSOR1' });
    expect(screen.queryByRole('button', { name: /Older/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Previous/ }));
    expect(await screen.findByRole('link', { name: 'Staff role changed' })).toBeInTheDocument();
    expect(router.state.location.search).toBe('');
  });

  it('empty and error states', async () => {
    const user = userEvent.setup();
    let fail = true;
    renderAt('/admin/audit-logs?outcome=denied', {
      [LIST]: () =>
        fail ? apiError(500, 'INTERNAL_ERROR', 'Boom') : apiPage([], cursorMeta(null)),
    });
    expect(await screen.findByText('Could not load the audit log')).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No events match these filters')).toBeInTheDocument();
  });

  it('is refused without audit:read, and sends no request', async () => {
    const { api } = renderAt('/admin/audit-logs', {}, staffWith([P.STAFF_MANAGE]));
    expect(await screen.findByText("You don't have access")).toBeInTheDocument();
    expect(callsTo(api, LIST)).toHaveLength(0);
  });
});

describe('audit event details', () => {
  it('shows every field and the metadata as text; redacted values are marked', async () => {
    const entry = auditEntry({
      metadata: {
        before: { status: 'active' },
        after: { status: 'suspended' },
        revokedSessions: 2,
        password: '[REDACTED]',
        note: '<img src=x onerror=alert(1)>',
        added: ['product:read', 'order:read'],
      },
    });
    renderAt(`/admin/audit-logs/${entry.id}`, {
      [`GET /admin/audit-logs/${entry.id}`]: () => apiResponse({ auditLog: entry }),
    });
    expect(await screen.findByRole('heading', { name: 'Staff role changed' })).toBeInTheDocument();
    expect(screen.getByText('203.0.113.9')).toBeInTheDocument();
    expect(screen.getByText('req-1')).toBeInTheDocument();
    expect(screen.getByText('Revoked Sessions')).toBeInTheDocument();
    expect(screen.getByText('suspended')).toBeInTheDocument();
    expect(screen.getByText('Redacted')).toBeInTheDocument();
    // Rendered as text, never as HTML.
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByText('product:read')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Other events by this actor' })).toHaveAttribute(
      'href',
      `/admin/audit-logs?actor=${entry.actor.id}`,
    );
  });

  it('a target is plain text when the viewer cannot open it', async () => {
    const auditor = staffWith([P.AUDIT_READ]);
    const entry = auditEntry();
    renderAt(
      `/admin/audit-logs/${entry.id}`,
      { [`GET /admin/audit-logs/${entry.id}`]: () => apiResponse({ auditLog: entry }) },
      auditor,
    );
    expect(await screen.findByText(entry.target.id)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: entry.target.id })).not.toBeInTheDocument();
  });

  it('unknown entry: not-found state', async () => {
    renderAt('/admin/audit-logs/a0000000000000000000000f', {
      'GET /admin/audit-logs/a0000000000000000000000f': () =>
        apiError(404, 'AUDIT_LOG_NOT_FOUND', 'Audit log entry not found'),
    });
    expect(await screen.findByText('Audit entry not found')).toBeInTheDocument();
  });
});

describe('audit filter helpers', () => {
  it('validate like the API', () => {
    expect(validateAuditFilters({ targetId: 'b00000000000000000000001' }).errors).toEqual({
      targetId: 'Choose a target type too',
    });
    expect(validateAuditFilters({ from: '2026-02-01', to: '2026-01-01' }).errors).toEqual({
      to: 'The end date must be after the start date',
    });
    expect(validateAuditFilters({ action: 'staff.teleported' }).errors.action).toBeDefined();
    expect(validateAuditFilters({ action: 'staff.invited', outcome: 'success' }).errors).toEqual(
      {},
    );
  });

  it('only send filled filters', () => {
    expect(toAuditQuery({ action: '', outcome: 'denied' }, { limit: 25 })).toEqual({
      limit: 25,
      cursor: undefined,
      outcome: 'denied',
    });
  });
});
