import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  apiError,
  apiResponse,
  callsTo,
  customerUser,
  mockApi,
  renderRoute,
  sessionResponse,
} from '../../test/renderRoute.jsx';

const ada = customerUser();
const home = {
  id: 'a1',
  fullName: 'Ada Lovelace',
  phone: '+44 20 7946 0958',
  line1: '12 St James Square',
  line2: null,
  city: 'London',
  state: 'Greater London',
  postalCode: 'SW1Y 4JH',
  country: 'GB',
  isDefault: true,
};
const work = { ...home, id: 'a2', line1: '1 Work Lane', isDefault: false };

/** A signed-in customer according to the API (cookie session), with an in-memory address book. */
function signedInApi(extra = {}, { addresses = [home, work] } = {}) {
  let book = addresses.map((a) => ({ ...a }));
  let signedIn = true; // like the server: after logout the session cookie no longer works
  return mockApi({
    'GET /auth/session': () => sessionResponse(signedIn ? ada : null),
    'GET /account/profile': () => apiResponse({ user: ada }),
    'GET /account/addresses': () => apiResponse({ addresses: book }),
    'POST /account/addresses/a2/default': () => {
      book = book.map((a) => ({ ...a, isDefault: a.id === 'a2' }));
      return apiResponse({ addresses: book });
    },
    'DELETE /account/addresses/a2': () => {
      book = book.filter((a) => a.id !== 'a2');
      return { status: 204, headers: {}, data: '' };
    },
    'POST /account/addresses': ({ data }) => {
      const created = {
        ...data,
        id: 'a3',
        line2: data.line2 || null,
        country: 'US',
        isDefault: false,
      };
      book = [...book, created];
      return apiResponse({ address: created }, { status: 201 });
    },
    'POST /auth/logout': () => {
      signedIn = false;
      return { status: 204, headers: {}, data: '' };
    },
    ...extra,
  });
}

describe('protected account routes', () => {
  it('load the session from the API and show the account overview', async () => {
    signedInApi();
    renderRoute('/account');
    expect(await screen.findByText('Hello, Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Overview' })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Account' });
    expect(within(nav).getByRole('link', { name: 'Addresses' })).toBeInTheDocument();
    expect(await screen.findByText(/12 St James Square/)).toBeInTheDocument();
  });

  it('refresh an expired session transparently', async () => {
    let refreshed = false;
    const api = mockApi({
      // Access token expired, refresh cookie still present.
      'GET /auth/session': () => sessionResponse(refreshed ? ada : null, { canRefresh: true }),
      'POST /auth/refresh': () => {
        refreshed = true;
        return apiResponse({ user: ada });
      },
      'GET /account/addresses': () => apiResponse({ addresses: [] }),
    });
    const { store } = renderRoute('/account');
    expect(await screen.findByText('Hello, Ada Lovelace')).toBeInTheDocument();
    expect(callsTo(api, 'POST /auth/refresh')).toHaveLength(1);
    expect(store.getState().auth).toEqual({ status: 'authenticated', user: ada });
  });

  it('send anonymous visitors to sign in without calling refresh, keeping the destination', async () => {
    const api = mockApi(); // /auth/session → { user: null, canRefresh: false }
    const { router, store } = renderRoute('/account/addresses');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(router.state.location.state).toEqual({ from: '/account/addresses' });
    expect(store.getState().auth.status).toBe('anonymous');
    expect(callsTo(api, 'GET /auth/session')).toHaveLength(1);
    expect(callsTo(api, 'POST /auth/refresh')).toHaveLength(0);
  });

  it('end the session when the API rejects the refresh token (invalid or revoked)', async () => {
    const api = mockApi({
      'GET /auth/session': () => sessionResponse(null, { canRefresh: true }),
      'POST /auth/refresh': () => apiError(401, 'INVALID_TOKEN', 'Your session is invalid'),
    });
    const { store } = renderRoute('/account');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(store.getState().auth).toEqual({ status: 'anonymous', user: null });
    expect(callsTo(api, 'POST /auth/refresh')).toHaveLength(1);
  });

  it.each([
    ['rate limited (429)', () => apiError(429, 'RATE_LIMITED', 'Too many requests')],
    ['a server error (503)', () => apiError(503, 'SERVICE_UNAVAILABLE', 'Unavailable')],
    [
      'a network failure',
      () => {
        throw new Error('Network Error');
      },
    ],
  ])(
    'keep the session unknown and offer a retry when refresh fails with %s',
    async (label, failure) => {
      const api = mockApi({
        'GET /auth/session': () => sessionResponse(null, { canRefresh: true }),
        'POST /auth/refresh': failure,
      });
      const { router, store } = renderRoute('/account');
      expect(await screen.findByText("We couldn't check your session")).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/account'); // no false redirect to sign-in
      expect(store.getState().auth.status).toBe('unknown');
      expect(callsTo(api, 'POST /auth/refresh')).toHaveLength(1); // no retry loop
    },
  );

  it('show an error with retry when the API is unreachable (no false redirect)', async () => {
    mockApi({
      'GET /auth/session': () => {
        throw new Error('Network Error'); // no response at all
      },
    });
    const { router } = renderRoute('/account');
    expect(await screen.findByText("We couldn't check your session")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/account');
  });

  it('sign out revokes the session through the API and returns home', async () => {
    const user = userEvent.setup();
    const api = signedInApi();
    const { router, store } = renderRoute('/account');
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(callsTo(api, 'POST /auth/logout')).toHaveLength(1);
    expect(store.getState().auth).toEqual({ status: 'anonymous', user: null });
  });
});

describe('profile & security', () => {
  it('saves the profile and shows a confirmation', async () => {
    const user = userEvent.setup();
    const api = signedInApi({
      'PATCH /account/profile': ({ data }) => apiResponse({ user: { ...ada, ...data } }),
    });
    const { store } = renderRoute('/account/profile');
    const name = await screen.findByLabelText('Full name');
    expect(screen.getByLabelText('Email')).toBeDisabled();
    await user.clear(name);
    await user.type(name, 'Ada King');
    await user.type(screen.getByLabelText('Phone (optional)'), '+44 20 7946 0000');
    await user.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(await screen.findByText('Your profile has been saved.')).toBeInTheDocument();
    expect(callsTo(api, 'PATCH /account/profile')[0].data).toEqual({
      name: 'Ada King',
      phone: '+44 20 7946 0000',
      marketingOptIn: false,
    });
    expect(store.getState().auth.user.name).toBe('Ada King');
  });

  it('shows the API error next to the current password', async () => {
    const user = userEvent.setup();
    signedInApi({
      'POST /auth/change-password': () =>
        apiError(400, 'INVALID_CURRENT_PASSWORD', 'Your current password is incorrect', [
          { path: 'body.currentPassword', message: 'Your current password is incorrect' },
        ]),
    });
    renderRoute('/account/profile');
    await user.type(await screen.findByLabelText('Current password'), 'not my password');
    await user.type(screen.getByLabelText('New password'), 'a brand new passphrase');
    await user.type(screen.getByLabelText('Confirm new password'), 'a brand new passphrase');
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('Your current password is incorrect')).toBeInTheDocument();
    expect(screen.getByLabelText('Current password')).toHaveAttribute('aria-invalid', 'true');
  });

  it('changes the password', async () => {
    const user = userEvent.setup();
    signedInApi({ 'POST /auth/change-password': () => apiResponse(null) });
    renderRoute('/account/profile');
    await user.type(await screen.findByLabelText('Current password'), 'correct horse battery');
    await user.type(screen.getByLabelText('New password'), 'a brand new passphrase');
    await user.type(screen.getByLabelText('Confirm new password'), 'a brand new passphrase');
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText(/Password changed/)).toBeInTheDocument();
    expect(screen.getByLabelText('Current password')).toHaveValue('');
  });
});

describe('address book', () => {
  it('lists addresses with the default marked', async () => {
    signedInApi();
    renderRoute('/account/addresses');
    const card = await screen.findByRole('article', { name: 'Address: 12 St James Square' });
    expect(within(card).getByText('Default')).toBeInTheDocument();
    expect(within(card).getByText(/United Kingdom/)).toBeInTheDocument();
    const other = screen.getByRole('article', { name: 'Address: 1 Work Lane' });
    expect(within(other).queryByText('Default')).not.toBeInTheDocument();
  });

  it('shows an empty state', async () => {
    signedInApi({}, { addresses: [] });
    renderRoute('/account/addresses');
    expect(await screen.findByText('No saved addresses')).toBeInTheDocument();
  });

  it('adds an address like at checkout: name, mobile, address, district, upazila', async () => {
    const user = userEvent.setup();
    const api = signedInApi();
    renderRoute('/account/addresses');
    await user.click(await screen.findByRole('button', { name: 'Add address' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add address' });
    // The account email is shown for reference (order emails go there), not editable.
    expect(within(dialog).getByLabelText('ইমেইল')).toHaveValue(ada.email);
    expect(within(dialog).getByLabelText('ইমেইল')).toBeDisabled();

    await user.click(within(dialog).getByRole('button', { name: 'Add address' }));
    expect(await within(dialog).findByText('আপনার নাম লিখুন')).toBeInTheDocument();
    expect(within(dialog).getByText('জেলা বেছে নিন')).toBeInTheDocument();
    expect(callsTo(api, 'POST /account/addresses')).toHaveLength(0);

    await user.type(within(dialog).getByLabelText('আপনার নাম'), 'Rahim Uddin');
    await user.type(within(dialog).getByLabelText('আপনার মোবাইল'), '01712345678');
    await user.type(within(dialog).getByLabelText('আপনার ঠিকানা'), 'House 12, Road 5');
    await user.selectOptions(within(dialog).getByLabelText('Select District'), 'Dhaka');
    await user.selectOptions(within(dialog).getByLabelText('Select Upazila'), 'Gulshan');
    await user.click(within(dialog).getByLabelText('Make this my default address'));
    await user.click(within(dialog).getByRole('button', { name: 'Add address' }));

    expect(await screen.findByText('Address added.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(callsTo(api, 'POST /account/addresses')[0].data).toEqual({
      fullName: 'Rahim Uddin',
      phone: '01712345678',
      line1: 'House 12, Road 5',
      area: 'Gulshan',
      city: 'Dhaka',
      state: 'Dhaka',
      country: 'BD',
      isDefault: true,
    });
  });

  it('edits a Bangladeshi address in the simple form (second line joined)', async () => {
    const user = userEvent.setup();
    const bd = {
      ...home,
      id: 'a9',
      fullName: 'Rahim Uddin',
      phone: '01712345678',
      line1: 'House 12',
      line2: 'Road 5',
      area: 'Gulshan',
      city: 'Dhaka',
      state: 'Dhaka',
      postalCode: null,
      country: 'BD',
    };
    const api = signedInApi(
      { 'PATCH /account/addresses/a9': ({ data }) => apiResponse({ address: { ...bd, ...data } }) },
      { addresses: [bd] },
    );
    renderRoute('/account/addresses');
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit address' });
    const line = within(dialog).getByLabelText('আপনার ঠিকানা');
    expect(line).toHaveValue('House 12, Road 5');
    expect(within(dialog).getByLabelText('Select Upazila')).toHaveValue('Gulshan');
    await user.clear(line);
    await user.type(line, 'House 14, Road 5');
    await user.click(within(dialog).getByRole('button', { name: 'Save address' }));
    expect(await screen.findByText('Address saved.')).toBeInTheDocument();
    expect(callsTo(api, 'PATCH /account/addresses/a9')[0].data).toEqual({
      fullName: 'Rahim Uddin',
      phone: '01712345678',
      line1: 'House 14, Road 5',
      line2: '',
      area: 'Gulshan',
      city: 'Dhaka',
      state: 'Dhaka',
      country: 'BD',
    });
  });

  it('an address in another country keeps the detailed form', async () => {
    const user = userEvent.setup();
    signedInApi({}, { addresses: [home] });
    renderRoute('/account/addresses');
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit address' });
    expect(within(dialog).getByText(/saved in the detailed format/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Street address')).toHaveValue('12 St James Square');
    expect(within(dialog).getByLabelText('Country')).toHaveValue('GB');
  });

  it('sets a default and deletes with confirmation', async () => {
    const user = userEvent.setup();
    const api = signedInApi();
    renderRoute('/account/addresses');
    const work = await screen.findByRole('article', { name: 'Address: 1 Work Lane' });
    await user.click(within(work).getByRole('button', { name: 'Set as default' }));
    expect(await screen.findByText('Default address updated.')).toBeInTheDocument();
    await waitFor(() =>
      expect(
        within(screen.getByRole('article', { name: 'Address: 1 Work Lane' })).getByText('Default'),
      ).toBeInTheDocument(),
    );

    const card = screen.getByRole('article', { name: 'Address: 1 Work Lane' });
    await user.click(within(card).getByRole('button', { name: 'Delete' }));
    await user.click(within(card).getByRole('button', { name: 'Yes, delete' }));
    expect(await screen.findByText('Address deleted.')).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByRole('article', { name: 'Address: 1 Work Lane' }),
      ).not.toBeInTheDocument(),
    );
    expect(callsTo(api, 'DELETE /account/addresses/a2')).toHaveLength(1);
  });
});
