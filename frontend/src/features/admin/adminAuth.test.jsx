import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import {
  apiError,
  apiResponse,
  callsTo,
  customerUser,
  mockApi,
  renderRoute,
  sessionResponse,
  signedInAs,
} from '../../test/renderRoute.jsx';
import { adminDestination } from './adminDestination.js';
import {
  apiPage,
  pageMeta,
  sessionAs,
  signedInStaff,
  staffMember,
  staffUser,
  staffWith,
} from './test/fixtures.js';

const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE';

async function fillLogin(user, email = 'grace@example.com', password = 'correct horse') {
  await user.type(await screen.findByLabelText('Email'), email);
  await user.type(screen.getByLabelText('Password'), password);
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('admin sign-in', () => {
  it('signs in through POST /auth/admin/login (never the customer endpoint) and opens the dashboard', async () => {
    const user = userEvent.setup();
    const staff = staffWith([P.DASHBOARD_READ]);
    const api = mockApi({ 'POST /auth/admin/login': () => apiResponse({ user: staff }) });
    const { store, router } = renderRoute('/admin/login');
    await fillLogin(user);

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin');
    expect(callsTo(api, 'POST /auth/admin/login')[0].data).toEqual({
      email: 'grace@example.com',
      password: 'correct horse',
    });
    expect(callsTo(api, 'POST /auth/login')).toHaveLength(0);
    expect(store.getState().auth).toMatchObject({ status: 'authenticated', user: staff });
    // Nothing about the session is stored by JavaScript.
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it('returns to the admin page the user originally asked for', async () => {
    const user = userEvent.setup();
    const staff = staffWith([P.STAFF_MANAGE]);
    mockApi({
      'POST /auth/admin/login': () => apiResponse({ user: staff }),
      'GET /admin/staff': () => apiPage([staffMember()], pageMeta(1)),
    });
    const { router } = renderRoute('/admin/staff');
    expect(await screen.findByRole('heading', { name: 'Staff sign in' })).toBeInTheDocument();
    await fillLogin(user);
    expect(await screen.findByRole('heading', { name: 'Staff' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin/staff');
  });

  it('only accepts admin pages as the destination', () => {
    expect(adminDestination('/admin/roles?x=1')).toBe('/admin/roles?x=1');
    expect(adminDestination('/admin')).toBe('/admin');
    expect(adminDestination('/account')).toBe('/admin');
    expect(adminDestination('//evil.example')).toBe('/admin');
    expect(adminDestination('/administrator')).toBe('/admin');
    expect(adminDestination('/admin/login')).toBe('/admin');
    expect(adminDestination(undefined)).toBe('/admin');
  });

  it('validates the form before sending anything', async () => {
    const user = userEvent.setup();
    const api = mockApi();
    renderRoute('/admin/login');
    await user.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(callsTo(api, 'POST /auth/admin/login')).toHaveLength(0);
  });

  it.each([
    [401, 'INVALID_CREDENTIALS', 'Incorrect email or password.'],
    [429, 'RATE_LIMITED', 'Too many sign-in attempts. Wait a minute and try again.'],
    [403, 'ACCOUNT_SUSPENDED', /has been suspended/],
    [423, 'ACCOUNT_LOCKED', 'Too many failed attempts (server message).'],
    [403, 'FORBIDDEN', 'This staff account has no role assigned.'],
  ])('shows a clear message for %i %s and stays signed out', async (status, code, message) => {
    const user = userEvent.setup();
    const serverMessage =
      code === 'ACCOUNT_LOCKED'
        ? 'Too many failed attempts (server message).'
        : 'This staff account has no role assigned.';
    mockApi({ 'POST /auth/admin/login': () => apiError(status, code, serverMessage) });
    const { store } = renderRoute('/admin/login');
    await fillLogin(user);
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(store.getState().auth.status).not.toBe('authenticated');
  });

  it('shows and hides the password', async () => {
    const user = userEvent.setup();
    renderRoute('/admin/login');
    const input = await screen.findByLabelText('Password');
    expect(input).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(input).toHaveAttribute('type', 'text');
    await user.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(input).toHaveAttribute('type', 'password');
  });

  it('sends signed-in staff straight to the dashboard', async () => {
    const staff = staffWith([]);
    mockApi(sessionAs(staff));
    const { router } = renderRoute('/admin/login', { preloadedState: signedInStaff(staff) });
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin');
  });

  it('tells a signed-in customer that staff sign-in replaces their session', async () => {
    const customer = customerUser();
    mockApi({ 'GET /auth/session': () => sessionResponse(customer) });
    renderRoute('/admin/login', { preloadedState: signedInAs(customer) });
    expect(await screen.findByText(/signed in to a customer account/)).toBeInTheDocument();
  });
});

describe('admin session', () => {
  it('starts from GET /auth/session: staff get the admin, customers are refused', async () => {
    mockApi(sessionAs(staffWith([])));
    renderRoute('/admin');
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
  });

  it('a customer session is refused in the admin area', async () => {
    mockApi({ 'GET /auth/session': () => sessionResponse(customerUser()) });
    renderRoute('/admin/staff');
    expect(await screen.findByText('Access denied')).toBeInTheDocument();
  });

  it('refreshes an expired session once and retries the request', async () => {
    const staff = staffWith([P.STAFF_MANAGE]);
    let expired = true;
    const api = mockApi({
      ...sessionAs(staff),
      'GET /admin/staff': () => {
        if (expired) return apiError(401, 'TOKEN_EXPIRED', 'Expired');
        return apiPage([staffMember()], pageMeta(1));
      },
      'POST /auth/refresh': () => {
        expired = false;
        return apiResponse({ user: staff });
      },
    });
    renderRoute('/admin/staff', { preloadedState: signedInStaff(staff) });
    expect(await screen.findByRole('link', { name: 'Ada Lovelace' })).toBeInTheDocument();
    expect(callsTo(api, 'POST /auth/refresh')).toHaveLength(1);
  });

  it('sends staff to the sign-in page when the session cannot be refreshed', async () => {
    const staff = staffWith([P.STAFF_MANAGE]);
    mockApi({
      ...sessionAs(staff),
      'GET /admin/staff': () => apiError(401, 'TOKEN_EXPIRED', 'Expired'),
      'POST /auth/refresh': () => apiError(401, 'INVALID_TOKEN', 'Invalid'),
    });
    const { router, store } = renderRoute('/admin/staff', {
      preloadedState: signedInStaff(staff),
    });
    expect(await screen.findByRole('heading', { name: 'Staff sign in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin/login');
    expect(store.getState().auth.status).toBe('anonymous');
  });

  it('signs out from the profile menu', async () => {
    const user = userEvent.setup();
    const staff = staffUser();
    let signedIn = true;
    // Like the server: once the cookies are cleared, the session endpoint answers anonymous.
    const api = mockApi({
      'GET /auth/session': () => sessionResponse(signedIn ? staff : null),
      'POST /auth/logout': () => {
        signedIn = false;
        return { status: 204, headers: {}, data: '' };
      },
    });
    const { router, store } = renderRoute('/admin', { preloadedState: signedInStaff(staff) });
    const menuButton = await screen.findByRole('button', { name: /Grace Hopper/ });
    await user.click(menuButton);
    expect(menuButton).toHaveAttribute('aria-expanded', 'true');
    const menu = document.getElementById(menuButton.getAttribute('aria-controls'));
    expect(within(menu).getByText('grace@example.com')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'Staff sign in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin/login');
    expect(store.getState().auth).toEqual({ status: 'anonymous', user: null });
    expect(callsTo(api, 'POST /auth/logout')).toHaveLength(1);
  });

  it('shows the staff name and role in the header', async () => {
    const staff = staffUser();
    mockApi(sessionAs(staff));
    renderRoute('/admin', { preloadedState: signedInStaff(staff) });
    const banner = await screen.findByRole('banner');
    expect(within(banner).getByText('Grace Hopper')).toBeInTheDocument();
    expect(within(banner).getByText('Super Admin')).toBeInTheDocument();
  });
});

describe('accept invitation', () => {
  const acceptPath = `/admin/accept-invite#token=${TOKEN}`;

  async function choosePassword(user, password = 'a brand new passphrase', confirm = password) {
    await user.type(await screen.findByLabelText('Password'), password);
    await user.type(screen.getByLabelText('Confirm password'), confirm);
    await user.click(screen.getByRole('button', { name: 'Activate account' }));
  }

  it('sets the password, then sends the new staff member to sign in', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'POST /auth/admin/accept-invite': () => apiResponse(null, { message: 'ready' }),
    });
    const { router, store } = renderRoute(acceptPath);
    expect(
      await screen.findByRole('heading', { name: 'Set up your staff account' }),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(TOKEN);
    await choosePassword(user);

    expect(await screen.findByText('Your staff account is ready')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin/login');
    expect(callsTo(api, 'POST /auth/admin/accept-invite')[0].data).toEqual({
      token: TOKEN,
      password: 'a brand new passphrase',
      confirmPassword: 'a brand new passphrase',
    });
    // Accepting does not sign in.
    expect(store.getState().auth.status).not.toBe('authenticated');
  });

  it('validates the passwords before sending', async () => {
    const user = userEvent.setup();
    const api = mockApi();
    renderRoute(acceptPath);
    await choosePassword(user, 'a brand new passphrase', 'something else entirely');
    expect(await screen.findByText(/do not match/i)).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Password'));
    await user.type(screen.getByLabelText('Password'), 'short');
    await user.click(screen.getByRole('button', { name: 'Activate account' }));
    expect(
      await screen.findByText(/at least 8 characters/i, { selector: 'p[id]' }),
    ).toBeInTheDocument();
    expect(callsTo(api, 'POST /auth/admin/accept-invite')).toHaveLength(0);
  });

  it('explains a missing or malformed link without calling the API', async () => {
    const api = mockApi();
    renderRoute('/admin/accept-invite');
    expect(
      await screen.findByRole('heading', { name: 'This invitation link is not valid' }),
    ).toBeInTheDocument();
    expect(callsTo(api, 'POST /auth/admin/accept-invite')).toHaveLength(0);
  });

  it.each([
    ['LINK_EXPIRED', 'This invitation has expired'],
    ['LINK_USED', 'This invitation was already used'],
    ['LINK_INVALID', 'This invitation link is not valid'],
  ])('%s', async (code, heading) => {
    const user = userEvent.setup();
    mockApi({
      'POST /auth/admin/accept-invite': () => apiError(400, code, 'server text'),
    });
    renderRoute(acceptPath);
    await choosePassword(user);
    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to staff sign in' })).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(TOKEN);
  });

  it('shows server password errors next to the field', async () => {
    const user = userEvent.setup();
    mockApi({
      'POST /auth/admin/accept-invite': () =>
        apiError(400, 'VALIDATION_ERROR', 'Invalid request', [
          { path: 'body.password', message: 'This password is too common' },
        ]),
    });
    renderRoute(acceptPath);
    await choosePassword(user);
    await waitFor(() =>
      expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(
        'This password is too common',
      ),
    );
  });
});
