import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { storefrontHandlers } from '../features/catalog/test/fixtures.js';
import {
  apiError,
  apiResponse,
  callsTo,
  mockApi,
  renderRoute,
  sessionResponse,
  staffState,
} from '../test/renderRoute.jsx';

describe('storefront layout and home page', () => {
  it('/ renders the hero, home sections, navigation and footer (no API status in the shop)', async () => {
    const request = mockApi(storefrontHandlers());
    renderRoute('/');
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: /considered essentials, made to last/i,
      }),
    ).toBeInTheDocument();
    for (const name of ['Shop by category', "Editor's picks", 'New arrivals']) {
      expect(await screen.findByRole('heading', { level: 2, name })).toBeInTheDocument();
    }
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(await within(nav).findByRole('link', { name: 'Clothing' })).toHaveAttribute(
      'href',
      '/c/clothing',
    );
    const footer = screen.getByRole('contentinfo');
    expect(within(footer).getByRole('heading', { name: 'Shipping & returns' })).toBeVisible();
    expect(within(footer).getByText(/^© \d{4} /)).toHaveClass('text-center');
    expect(screen.queryByText(/API connected/)).not.toBeInTheDocument();
    expect(request).not.toHaveBeenCalledWith(expect.objectContaining({ url: '/', method: 'GET' }));
  });

  it('the admin dashboard shows an error state with the request id when the API fails', async () => {
    mockApi({
      ...storefrontHandlers(),
      'GET /auth/session': () => sessionResponse(staffState().auth.user),
      'GET /': () => ({
        response: {
          status: 503,
          headers: {},
          data: {
            success: false,
            error: { code: 'NOT_READY', message: 'Service is not ready' },
            requestId: 'req-42',
          },
        },
      }),
    });
    renderRoute('/admin', { preloadedState: staffState() });
    const system = (await screen.findByRole('heading', { name: 'System' })).closest('section');
    const alert = await within(system).findByRole('alert');
    expect(within(alert).getByText('Service is not ready')).toBeInTheDocument();
    expect(within(alert).getByText('Reference: req-42')).toBeInTheDocument();
    expect(within(alert).getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });

  it('newsletter validates the email, saves it and shows the confirmation', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      ...storefrontHandlers(),
      'POST /newsletter/subscribers': () =>
        apiResponse(null, { status: 201, message: 'You are subscribed' }),
    });
    renderRoute('/');
    // The newsletter section is lazy-loaded.
    await user.click(await screen.findByRole('button', { name: 'Subscribe' }));
    expect(await screen.findByText('Enter your email or phone number')).toBeInTheDocument();
    const field = screen.getByLabelText('Email or phone number');
    await user.type(field, 'reader@example');
    await user.click(screen.getByRole('button', { name: 'Subscribe' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(callsTo(api, 'POST /newsletter/subscribers')).toHaveLength(0);
    await user.clear(field);
    await user.type(field, ' Reader@Example.com ');
    await user.click(screen.getByRole('button', { name: 'Subscribe' }));
    const status = (await screen.findByText("Thanks! You're on the list.")).closest(
      '[role="status"]',
    );
    expect(status).toHaveTextContent('by email');
    const [request] = callsTo(api, 'POST /newsletter/subscribers');
    expect(request.data).toEqual({ email: 'reader@example.com' });
    // "Sign up another" brings back an empty form.
    await user.click(within(status).getByRole('button', { name: 'Sign up another' }));
    expect(screen.getByLabelText('Email or phone number')).toHaveValue('');
  });

  it('newsletter accepts a phone number instead of an email', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      ...storefrontHandlers(),
      'POST /newsletter/subscribers': () => apiResponse(null, { status: 201 }),
    });
    renderRoute('/');
    const field = await screen.findByLabelText('Email or phone number');
    await user.type(field, '12');
    await user.click(screen.getByRole('button', { name: 'Subscribe' }));
    expect(
      await screen.findByText('Enter a valid email address or phone number'),
    ).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, '+880 1712-345678');
    await user.click(screen.getByRole('button', { name: 'Subscribe' }));
    const status = (await screen.findByText("Thanks! You're on the list.")).closest(
      '[role="status"]',
    );
    expect(status).toHaveTextContent('by phone');
    expect(callsTo(api, 'POST /newsletter/subscribers')[0].data).toEqual({
      phone: '+8801712345678',
    });
  });

  it('newsletter shows the API refusal (turned off meanwhile)', async () => {
    const user = userEvent.setup();
    mockApi({
      ...storefrontHandlers(),
      'POST /newsletter/subscribers': () =>
        apiError(403, 'NEWSLETTER_DISABLED', 'Newsletter sign-up is not available right now'),
    });
    renderRoute('/');
    await user.type(await screen.findByLabelText('Email or phone number'), 'reader@example.com');
    await user.click(screen.getByRole('button', { name: 'Subscribe' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Newsletter sign-up is not available right now',
    );
  });

  it('shows the admin text of the promo banner and newsletter', async () => {
    mockApi({
      ...storefrontHandlers(),
      'GET /settings/public': () =>
        apiResponse({
          homePromo: {
            enabled: true,
            eyebrow: '',
            title: 'Eid collection',
            body: 'New panjabi',
            ctaLabel: 'Shop Eid',
            ctaLink: '/c/clothing',
            image: { url: 'https://cdn.example/eid.webp', mediaId: 'm1' },
            imageAlt: 'Panjabi on a rail',
          },
          homeNewsletter: { enabled: true, title: 'Join us', body: '', buttonLabel: 'Join' },
        }),
    });
    renderRoute('/');
    const promo = (await screen.findByRole('heading', { name: 'Eid collection' })).closest(
      'section',
    );
    expect(within(promo).getByRole('link', { name: /Shop Eid/ })).toHaveAttribute(
      'href',
      '/c/clothing',
    );
    expect(within(promo).getByRole('img', { name: 'Panjabi on a rail' })).toHaveAttribute(
      'src',
      'https://cdn.example/eid.webp',
    );
    expect(await screen.findByRole('heading', { name: 'Join us' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Join' })).toBeInTheDocument();
  });

  it('shows the admin "why shop with us" items, and hides the strip when it is off', async () => {
    mockApi({
      ...storefrontHandlers(),
      'GET /settings/public': () =>
        apiResponse({
          homeValueProps: {
            enabled: true,
            items: [
              { icon: 'card', title: 'Cash on delivery', body: 'Pay when it arrives.' },
              { icon: 'truck', title: 'Nationwide delivery', body: '' },
            ],
          },
        }),
    });
    const first = renderRoute('/');
    const strip = await screen.findByRole('region', { name: 'Why shop with us' });
    expect(
      within(strip)
        .getAllByRole('heading')
        .map((h) => h.textContent),
    ).toEqual(['Cash on delivery', 'Nationwide delivery']);
    expect(within(strip).getByText('Pay when it arrives.')).toBeInTheDocument();
    expect(within(strip).queryByText('Clear delivery costs')).not.toBeInTheDocument();
    first.unmount();

    mockApi({
      ...storefrontHandlers(),
      'GET /settings/public': () =>
        apiResponse({
          homeValueProps: { enabled: false, items: [{ icon: 'card', title: 'X', body: '' }] },
        }),
    });
    renderRoute('/');
    expect(await screen.findByRole('heading', { name: 'New arrivals' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Why shop with us' })).not.toBeInTheDocument();
  });

  it('hides the promo banner and newsletter turned off in the settings', async () => {
    mockApi({
      ...storefrontHandlers(),
      'GET /settings/public': () =>
        apiResponse({
          homePromo: { enabled: false, title: 'Hidden promo' },
          homeNewsletter: { enabled: false, title: 'Hidden newsletter' },
        }),
    });
    renderRoute('/');
    expect(await screen.findByRole('heading', { name: 'New arrivals' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Hidden promo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Soft light/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Email or phone number')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Subscribe' })).not.toBeInTheDocument();
  });

  it('unknown paths render the 404 page', async () => {
    renderRoute('/does-not-exist');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });

  it('/account sends anonymous visitors to sign in (session checked with the API)', async () => {
    const { router } = renderRoute('/account');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });
});

describe('admin routes', () => {
  it('/admin redirects anonymous visitors to /admin/login (no fake session)', async () => {
    const { router, store } = renderRoute('/admin');
    expect(await screen.findByRole('heading', { name: 'Staff sign in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin/login');
    expect(store.getState().auth.status).toBe('anonymous');
  });

  it('/admin/login renders without the storefront or admin layout', async () => {
    renderRoute('/admin/login');
    await screen.findByRole('heading', { name: 'Staff sign in' });
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Admin' })).not.toBeInTheDocument();
  });

  it('/admin renders the admin layout for an authenticated staff user', async () => {
    renderRoute('/admin', { preloadedState: staffState() });
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Admin' });
    expect(within(nav).getByRole('link', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.getByText('staff@example.com')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
  });

  it('hides sidebar items the user lacks permission for (the dashboard is for every staff member)', async () => {
    renderRoute('/admin', { preloadedState: staffState({ permissions: [] }) });
    await screen.findByRole('heading', { name: 'Dashboard' });
    const nav = screen.getByRole('navigation', { name: 'Admin' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Dashboard']);
  });

  it('denies customer accounts', async () => {
    renderRoute('/admin', { preloadedState: staffState({ accountType: 'customer' }) });
    expect(await screen.findByText('Access denied')).toBeInTheDocument();
    expect(screen.getByText(/This area is for staff accounts/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to your account' })).toHaveAttribute(
      'href',
      '/account',
    );
    expect(screen.queryByRole('navigation', { name: 'Admin' })).not.toBeInTheDocument();
  });
});

describe('staff accounts in the shop', () => {
  const staff = staffState().auth.user;
  const asStaff = { 'GET /auth/session': () => sessionResponse(staff) };
  it('the account icon and footer link open the admin, not the customer account', async () => {
    mockApi({ ...storefrontHandlers(), ...asStaff });
    renderRoute('/', { preloadedState: staffState() });
    const header = await screen.findByRole('banner');
    expect(await within(header).findByRole('link', { name: 'Admin dashboard' })).toHaveAttribute(
      'href',
      '/admin',
    );
    const footer = screen.getByRole('contentinfo');
    expect(within(footer).getByRole('link', { name: 'Admin dashboard' })).toHaveAttribute(
      'href',
      '/admin',
    );
    expect(screen.queryByRole('link', { name: 'Your account' })).not.toBeInTheDocument();
  });

  it('/account explains the staff account and offers the admin or signing out', async () => {
    const user = userEvent.setup();
    let signedIn = true;
    const api = mockApi({
      ...storefrontHandlers(),
      'GET /auth/session': () => sessionResponse(signedIn ? staff : null),
      'POST /auth/logout': () => {
        signedIn = false;
        return apiResponse(null);
      },
    });
    const { router } = renderRoute('/account', { preloadedState: staffState() });
    expect(await screen.findByText('Access denied')).toBeInTheDocument();
    expect(
      screen.getByText(/You are signed in with a staff account \(staff@example.com\)/),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to admin dashboard' })).toHaveAttribute(
      'href',
      '/admin',
    );
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(callsTo(api, 'POST /auth/logout')).toHaveLength(1);
    // Signed out: the customer sign-in page, which returns to /account afterwards.
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });
});

describe('admin login form', () => {
  it('validates with the shared Zod schema', async () => {
    const user = userEvent.setup();
    renderRoute('/admin/login');
    await user.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(screen.getByText('Password is required')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
  });
});
