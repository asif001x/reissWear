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

const TOKEN = 'T'.repeat(43);
const PASSWORD = 'correct horse battery';

describe('registration', () => {
  it('validates with the shared schema before sending anything', async () => {
    const user = userEvent.setup();
    const api = mockApi();
    renderRoute('/register');
    await user.click(await screen.findByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Enter your name')).toBeInTheDocument();
    expect(screen.getByText('Enter a valid email address')).toBeInTheDocument();
    expect(screen.getByText('You must accept the terms to create an account')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Password'), 'password');
    await user.type(screen.getByLabelText('Confirm password'), 'different');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText(/too common/i)).toBeInTheDocument();
    expect(screen.getByText('Passwords do not match')).toBeInTheDocument();
    expect(callsTo(api, 'POST /auth/register')).toHaveLength(0);
  });

  it('submits the form and asks the customer to check their inbox', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'POST /auth/register': () =>
        apiResponse({ verificationRequired: true }, { status: 202, message: 'Thanks!' }),
    });
    renderRoute('/register');
    await user.type(await screen.findByLabelText('Full name'), 'Ada Lovelace');
    await user.type(screen.getByLabelText('Email'), 'ada@example.com');
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.type(screen.getByLabelText('Confirm password'), PASSWORD);
    await user.click(screen.getByLabelText(/I agree to the terms/));
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('heading', { name: 'Check your inbox' })).toBeInTheDocument();
    expect(screen.getByText('ada@example.com')).toBeInTheDocument();
    const [request] = callsTo(api, 'POST /auth/register');
    expect(request.data).toMatchObject({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      acceptTerms: true,
      password: PASSWORD,
    });
  });

  it('with verification OFF (the store default) the account is ready to sign in', async () => {
    const user = userEvent.setup();
    mockApi({
      'POST /auth/register': () =>
        apiResponse({ verificationRequired: false }, { status: 202, message: 'Thanks!' }),
    });
    renderRoute('/register');
    await user.type(await screen.findByLabelText('Full name'), 'Ada Lovelace');
    await user.type(screen.getByLabelText('Email'), 'ada@example.com');
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.type(screen.getByLabelText('Confirm password'), PASSWORD);
    await user.click(screen.getByLabelText(/I agree to the terms/));
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(
      await screen.findByRole('heading', { name: 'Your account is ready' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Check your inbox' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to sign in' })).toHaveAttribute('href', '/login');
  });

  it('shows API errors (e.g. email not configured) without a fake success', async () => {
    const user = userEvent.setup();
    mockApi({
      'POST /auth/register': () =>
        apiError(503, 'EMAIL_NOT_CONFIGURED', 'Email delivery is not available right now.'),
    });
    renderRoute('/register');
    await user.type(await screen.findByLabelText('Full name'), 'Ada');
    await user.type(screen.getByLabelText('Email'), 'ada@example.com');
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.type(screen.getByLabelText('Confirm password'), PASSWORD);
    await user.click(screen.getByLabelText(/I agree to the terms/));
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(
      await screen.findByText('Email delivery is not available right now.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Check your inbox' })).not.toBeInTheDocument();
  });

  it('toggles password visibility', async () => {
    const user = userEvent.setup();
    renderRoute('/register');
    const field = await screen.findByLabelText('Password');
    expect(field).toHaveAttribute('type', 'password');
    const [toggle] = screen.getAllByRole('button', { name: /show password/i });
    await user.click(toggle);
    expect(field).toHaveAttribute('type', 'text');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('sign in', () => {
  async function signIn(user, email = 'ada@example.com', password = PASSWORD) {
    await user.type(await screen.findByLabelText('Email'), email);
    await user.type(screen.getByLabelText('Password'), password);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
  }

  it('signs in through the API and returns to the page the customer wanted', async () => {
    const user = userEvent.setup();
    const ada = customerUser();
    let signedIn = false;
    const api = mockApi({
      'POST /auth/login': () => {
        signedIn = true;
        return apiResponse({ user: ada });
      },
      'GET /auth/session': () => sessionResponse(signedIn ? ada : null),
      'GET /account/profile': () => apiResponse({ user: ada }),
    });
    const { router, store } = renderRoute('/account/profile');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));

    await signIn(user);
    await waitFor(() => expect(router.state.location.pathname).toBe('/account/profile'));
    expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument();
    expect(store.getState().auth).toEqual({ status: 'authenticated', user: ada });
    expect(callsTo(api, 'POST /auth/login')[0].data).toEqual({
      email: 'ada@example.com',
      password: PASSWORD,
      rememberMe: false,
    });
  });

  it('shows a generic error for wrong credentials and stays signed out', async () => {
    const user = userEvent.setup();
    mockApi({
      'POST /auth/login': () => apiError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password'),
    });
    const { store } = renderRoute('/login');
    await signIn(user);
    expect(await screen.findByText('Incorrect email or password')).toBeInTheDocument();
    expect(store.getState().auth.status).not.toBe('authenticated');
  });

  it('offers to resend the confirmation email for unverified accounts', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'POST /auth/login': () => apiError(403, 'EMAIL_NOT_VERIFIED', 'Please confirm your email.'),
      'POST /auth/resend-verification': () => apiResponse(null, { status: 202 }),
    });
    renderRoute('/login');
    await signIn(user);
    expect(await screen.findByText('Please confirm your email address')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send a new confirmation link' }));
    expect(await screen.findByText(/A new link is on its way/)).toBeInTheDocument();
    expect(callsTo(api, 'POST /auth/resend-verification')[0].data).toEqual({
      email: 'ada@example.com',
    });
  });

  it('disables the submit button while signing in', async () => {
    const user = userEvent.setup();
    mockApi({ 'POST /auth/login': () => new Promise(() => {}) });
    renderRoute('/login');
    await signIn(user);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
  });

  it('never redirects to another site after sign-in', async () => {
    const user = userEvent.setup();
    const ada = customerUser();
    mockApi({ 'POST /auth/login': () => apiResponse({ user: ada }) });
    const { router } = renderRoute('/login', { state: { from: '//evil.example/phish' } });
    await signIn(user);
    await waitFor(() => expect(router.state.location.pathname).toBe('/account'));
  });
});

describe('email verification page', () => {
  it('confirms the email once from the link token', async () => {
    const api = mockApi({ 'POST /auth/verify-email': () => apiResponse(null) });
    renderRoute(`/verify-email#token=${TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'Email confirmed' })).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/login',
    );
    expect(callsTo(api, 'POST /auth/verify-email')).toHaveLength(1);
    expect(callsTo(api, 'POST /auth/verify-email')[0].data).toEqual({ token: TOKEN });
  });

  it('offers a new link when the token expired', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'POST /auth/verify-email': () => apiError(400, 'LINK_EXPIRED', 'This link has expired.'),
      'POST /auth/resend-verification': () => apiResponse(null, { status: 202 }),
    });
    renderRoute(`/verify-email#token=${TOKEN}`);
    expect(
      await screen.findByRole('heading', { name: 'This link has expired' }),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText('Email'), 'ada@example.com');
    await user.click(screen.getByRole('button', { name: 'Send a new confirmation link' }));
    expect(await screen.findByText(/a new link is on its way/i)).toBeInTheDocument();
    expect(callsTo(api, 'POST /auth/resend-verification')).toHaveLength(1);
  });

  it('explains an already-used link and a missing token', async () => {
    mockApi({ 'POST /auth/verify-email': () => apiError(400, 'LINK_USED', 'Used.') });
    const { unmount } = renderRoute(`/verify-email#token=${TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'Link already used' })).toBeInTheDocument();
    unmount();
    renderRoute('/verify-email');
    expect(
      await screen.findByRole('heading', { name: 'This link is invalid' }),
    ).toBeInTheDocument();
  });
});

describe('forgot and reset password', () => {
  it('forgot-password always shows the same neutral confirmation', async () => {
    const user = userEvent.setup();
    const api = mockApi({ 'POST /auth/forgot-password': () => apiResponse(null, { status: 202 }) });
    renderRoute('/forgot-password');
    await user.click(await screen.findByRole('button', { name: 'Email me a reset link' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Email'), 'ada@example.com');
    await user.click(screen.getByRole('button', { name: 'Email me a reset link' }));
    expect(await screen.findByText(/If an account exists for ada@example.com/)).toBeInTheDocument();
    expect(callsTo(api, 'POST /auth/forgot-password')[0].data).toEqual({
      email: 'ada@example.com',
    });
  });

  it('reset-password sets a new password with the link token', async () => {
    const user = userEvent.setup();
    const api = mockApi({ 'POST /auth/reset-password': () => apiResponse(null) });
    renderRoute(`/reset-password#token=${TOKEN}`);
    await user.type(await screen.findByLabelText('New password'), 'a brand new passphrase');
    await user.type(screen.getByLabelText('Confirm new password'), 'a brand new passphrase');
    await user.click(screen.getByRole('button', { name: 'Update password' }));
    expect(await screen.findByRole('heading', { name: 'Password updated' })).toBeInTheDocument();
    expect(callsTo(api, 'POST /auth/reset-password')[0].data).toEqual({
      token: TOKEN,
      password: 'a brand new passphrase',
      confirmPassword: 'a brand new passphrase',
    });
  });

  it('reset-password handles expired links and missing tokens', async () => {
    const user = userEvent.setup();
    mockApi({
      'POST /auth/reset-password': () => apiError(400, 'LINK_EXPIRED', 'This link has expired.'),
    });
    const { unmount } = renderRoute(`/reset-password#token=${TOKEN}`);
    await user.type(await screen.findByLabelText('New password'), 'a brand new passphrase');
    await user.type(screen.getByLabelText('Confirm new password'), 'a brand new passphrase');
    await user.click(screen.getByRole('button', { name: 'Update password' }));
    const card = (await screen.findByRole('heading', { name: "This link can't be used" }))
      .parentElement;
    expect(within(card).getByText('This link has expired.')).toBeInTheDocument();
    unmount();
    renderRoute('/reset-password');
    expect(
      await screen.findByRole('heading', { name: 'This link is invalid' }),
    ).toBeInTheDocument();
  });
});
