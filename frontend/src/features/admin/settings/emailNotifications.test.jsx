import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DEFAULT_EMAIL_NOTIFICATIONS } from '@shop/shared/constants/emailNotifications';
import { SYSTEM_ROLE_PERMISSIONS } from '@shop/shared/constants/roles';
import { DEFAULT_SETTINGS, SETTING_KEYS } from '@shop/shared/constants/settings';
import {
  apiError,
  apiResponse,
  callsTo,
  mockApi,
  renderRoute,
} from '../../../test/renderRoute.jsx';
import { sessionAs, signedInStaff, staffUser } from '../test/fixtures.js';

// Settings → Email notifications against mocked responses shaped like
// settings.service.js getAdminSettings().

const meta = { updatedAt: null, updatedBy: null };
const settings = (switches = {}, { configured = true, ...extra } = {}) =>
  apiResponse({
    settings: {
      customerAccounts: { requireEmailVerification: false, allowGuestCheckout: true, ...meta },
      store: { ...DEFAULT_SETTINGS[SETTING_KEYS.GENERAL], ...meta },
      homeHero: { ...DEFAULT_SETTINGS[SETTING_KEYS.HOME_HERO], ...meta },
      emailNotifications: { ...DEFAULT_EMAIL_NOTIFICATIONS, ...meta, ...switches, ...extra },
      emailDelivery: { provider: 'resend', configured },
    },
  });

const render = (user) => renderRoute('/admin/settings', { preloadedState: signedInStaff(user) });
const card = async () =>
  within((await screen.findByRole('heading', { name: 'Email notifications' })).closest('section'));
const switchFor = async (name) => (await card()).findByRole('switch', { name });

const adminUser = () =>
  staffUser({ role: 'admin', roleName: 'Admin', permissions: [...SYSTEM_ROLE_PERMISSIONS.admin] });

describe('admin settings: email notifications', () => {
  it('shows the persisted value of every optional email and the security emails as always on', async () => {
    const owner = staffUser();
    mockApi({
      ...sessionAs(owner),
      'GET /admin/settings': () =>
        settings(
          { orderDelivered: false },
          {
            updatedAt: '2026-11-29T10:00:00.000Z',
            updatedBy: { id: 'u1', name: 'Ada Owner' },
          },
        ),
    });
    render(owner);
    const section = await card();
    for (const name of ['Account welcome', 'Staff invitation', 'Order placed confirmation']) {
      expect(await switchFor(name)).toHaveAttribute('aria-checked', 'true');
    }
    expect(await switchFor('Order delivered notification')).toHaveAttribute(
      'aria-checked',
      'false',
    );
    expect(section.getAllByRole('switch')).toHaveLength(4);
    for (const name of ['Email verification', 'Forgot password', 'Password reset confirmation']) {
      expect(section.getByRole('heading', { name })).toBeInTheDocument();
      expect(section.queryByRole('switch', { name })).not.toBeInTheDocument();
    }
    expect(section.getAllByText('Always on')).toHaveLength(4);
    expect(section.getByText(/by Ada Owner/)).toBeInTheDocument();
    expect(section.getAllByText('ON')).toHaveLength(3);
    expect(section.getAllByText('OFF')).toHaveLength(1);
  });

  it('warns before turning an email off, then shows what the server saved', async () => {
    const user = userEvent.setup();
    const owner = staffUser();
    const api = mockApi({
      ...sessionAs(owner),
      'GET /admin/settings': () => settings(),
      'PATCH /admin/settings/email-notifications': () => settings({ staffInvitation: false }),
    });
    render(owner);
    await user.click(await switchFor('Staff invitation'));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Turn staff invitation emails OFF?')).toBeInTheDocument();
    expect(within(dialog).getByText(/Staff cannot be invited/)).toBeInTheDocument();
    expect(callsTo(api, 'PATCH /admin/settings/email-notifications')).toHaveLength(0);

    await user.click(within(dialog).getByRole('button', { name: 'Turn off' }));
    await waitFor(() =>
      expect(callsTo(api, 'PATCH /admin/settings/email-notifications')).toHaveLength(1),
    );
    expect(callsTo(api, 'PATCH /admin/settings/email-notifications')[0].data).toEqual({
      staffInvitation: false,
    });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    // The cache upsert re-renders the switch just after the dialog closes: wait for it.
    const sw = await switchFor('Staff invitation');
    await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'false'), { timeout: 5000 });
    expect(await screen.findByText('Staff invitation emails are now OFF.')).toBeInTheDocument();
  });

  it('cancelling the warning changes nothing', async () => {
    const user = userEvent.setup();
    const owner = staffUser();
    const api = mockApi({ ...sessionAs(owner), 'GET /admin/settings': () => settings() });
    render(owner);
    await user.click(await switchFor('Account welcome'));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(callsTo(api, 'PATCH /admin/settings/email-notifications')).toHaveLength(0);
    expect(await switchFor('Account welcome')).toHaveAttribute('aria-checked', 'true');
  });

  it('turns an email back on without a warning', async () => {
    const user = userEvent.setup();
    const owner = staffUser();
    const api = mockApi({
      ...sessionAs(owner),
      'GET /admin/settings': () => settings({ orderPlaced: false }),
      'PATCH /admin/settings/email-notifications': () => settings(),
    });
    render(owner);
    await user.click(await switchFor('Order placed confirmation'));
    await waitFor(() =>
      expect(callsTo(api, 'PATCH /admin/settings/email-notifications')[0]?.data).toEqual({
        orderPlaced: true,
      }),
    );
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(await screen.findByText('Order placed confirmation emails are now ON.')).toBeVisible();
    expect(await switchFor('Order placed confirmation')).toHaveAttribute('aria-checked', 'true');
  });

  it('a failed save shows the error and keeps the persisted value', async () => {
    const user = userEvent.setup();
    const owner = staffUser();
    mockApi({
      ...sessionAs(owner),
      'GET /admin/settings': () => settings(),
      'PATCH /admin/settings/email-notifications': () =>
        apiError(403, 'FORBIDDEN', 'You do not have permission to perform this action'),
    });
    render(owner);
    await user.click(await switchFor('Order delivered notification'));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Turn off' }));
    expect(await within(dialog).findByText(/do not have permission/)).toBeInTheDocument();
    expect(await switchFor('Order delivered notification')).toHaveAttribute('aria-checked', 'true');
  });

  it('staff other than the Super Admin see the switches but cannot use them', async () => {
    const admin = adminUser();
    mockApi({ ...sessionAs(admin), 'GET /admin/settings': () => settings() });
    render(admin);
    const section = await card();
    for (const sw of await section.findAllByRole('switch')) expect(sw).toBeDisabled();
    expect(section.getByText(/Only the Super Admin can turn these emails on or off/)).toBeVisible();
  });

  it('says so when email delivery is not configured on the server', async () => {
    const owner = staffUser();
    mockApi({
      ...sessionAs(owner),
      'GET /admin/settings': () => settings({}, { configured: false }),
    });
    render(owner);
    expect(await (await card()).findByText(/Email delivery is not configured/)).toBeVisible();
  });
});
