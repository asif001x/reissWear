import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { DEFAULT_SETTINGS, SETTING_KEYS } from '@shop/shared/constants/settings';
import { apiResponse, callsTo, mockApi, renderRoute } from '../../../test/renderRoute.jsx';
import {
  apiPage,
  pageMeta,
  sessionAs,
  signedInStaff,
  staffUser,
  staffWith,
} from '../test/fixtures.js';

// /admin/settings → home page promo banner, "why shop with us" and newsletter sign-up;
// /admin/newsletter.

// Groups as getAdminSettings() returns them (defaults, never saved).
const saved = (key, extra = {}) => ({
  ...DEFAULT_SETTINGS[key],
  updatedAt: null,
  updatedBy: null,
  ...extra,
});
const promoFixture = (extra = {}) => ({
  ...DEFAULT_SETTINGS[SETTING_KEYS.HOME_PROMO],
  updatedAt: null,
  updatedBy: null,
  ...extra,
});
const newsletterFixture = (extra = {}) => ({
  ...DEFAULT_SETTINGS[SETTING_KEYS.HOME_NEWSLETTER],
  updatedAt: null,
  updatedBy: null,
  ...extra,
});
const withSections = ({
  homePromo,
  homeNewsletter,
  homeValueProps,
  orderLimits,
  imageOptimization,
  steadfast,
} = {}) =>
  apiResponse({
    settings: {
      customerAccounts: { requireEmailVerification: false, updatedAt: null, updatedBy: null },
      store: saved(SETTING_KEYS.GENERAL),
      homeHero: saved(SETTING_KEYS.HOME_HERO),
      homePromo: promoFixture(homePromo),
      homeNewsletter: newsletterFixture(homeNewsletter),
      homeValueProps: saved(SETTING_KEYS.HOME_VALUE_PROPS, homeValueProps),
      orderLimits: saved(SETTING_KEYS.ORDER_LIMITS, orderLimits),
      imageOptimization: saved(SETTING_KEYS.IMAGE_OPTIMIZATION, imageOptimization),
      steadfast: saved(SETTING_KEYS.STEADFAST, steadfast),
    },
  });

const renderAt = (path, user) => renderRoute(path, { preloadedState: signedInStaff(user) });

describe('admin settings: home promo banner', () => {
  it('turns it off and edits the text, sending only what changed', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = mockApi({
      ...sessionAs(admin),
      'GET /admin/settings': () => withSections(),
      'PATCH /admin/settings': () =>
        withSections({
          homePromo: { enabled: false, title: 'Eid sale', updatedAt: '2026-11-30T10:00:00Z' },
        }),
    });
    renderAt('/admin/settings', admin);
    const show = await screen.findByLabelText('Show the promo banner on the home page');
    expect(show).toBeChecked();
    await user.click(show);
    const title = screen.getByLabelText('Promo heading');
    await user.clear(title);
    await user.type(title, 'Eid sale');
    await user.click(screen.getByRole('button', { name: 'Save promo banner' }));
    await waitFor(() => expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(1));
    expect(callsTo(api, 'PATCH /admin/settings')[0].data).toEqual({
      homePromo: { enabled: false, title: 'Eid sale' },
    });
    expect(
      await screen.findByLabelText('Show the promo banner on the home page'),
    ).not.toBeChecked();
  });

  it('needs a link for a button that has text (shared rules, nothing sent)', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = mockApi({ ...sessionAs(admin), 'GET /admin/settings': () => withSections() });
    renderAt('/admin/settings', admin);
    await user.clear(await screen.findByLabelText('Promo button link'));
    await user.click(screen.getByRole('button', { name: 'Save promo banner' }));
    expect(await screen.findByText('Enter the page this button opens')).toBeVisible();
    expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(0);
  });
});

describe('admin settings: home newsletter', () => {
  it('turns the sign-up off and changes the button text', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = mockApi({
      ...sessionAs(admin),
      'GET /admin/settings': () => withSections(),
      'PATCH /admin/settings': () =>
        withSections({ homeNewsletter: { enabled: false, buttonLabel: 'Join' } }),
    });
    renderAt('/admin/settings', admin);
    await user.click(await screen.findByLabelText(/Show the newsletter sign-up/));
    const label = screen.getByLabelText('Newsletter button text');
    await user.clear(label);
    await user.type(label, 'Join');
    await user.click(screen.getByRole('button', { name: 'Save newsletter sign-up' }));
    await waitFor(() => expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(1));
    expect(callsTo(api, 'PATCH /admin/settings')[0].data).toEqual({
      homeNewsletter: { enabled: false, buttonLabel: 'Join' },
    });
  });

  it('read-only staff see disabled fields and no save button', async () => {
    const viewer = staffWith([P.SETTINGS_READ]);
    mockApi({ ...sessionAs(viewer), 'GET /admin/settings': () => withSections() });
    renderAt('/admin/settings', viewer);
    expect(await screen.findByLabelText('Newsletter heading')).toBeDisabled();
    expect(screen.getByLabelText('Promo heading')).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: 'Save newsletter sign-up' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'View subscribers' })).not.toBeInTheDocument();
  });
});

describe('/admin/newsletter', () => {
  const subscribers = [
    { id: 's3', email: null, phone: '+8801712345678', createdAt: '2026-11-30T10:00:00.000Z' },
    { id: 's2', email: 'b@example.com', phone: null, createdAt: '2026-11-30T09:00:00.000Z' },
    { id: 's1', email: 'a@example.com', phone: null, createdAt: '2026-11-29T09:00:00.000Z' },
  ];

  it('lists the subscribers and searches through the URL', async () => {
    const user = userEvent.setup();
    const staff = staffWith([P.CUSTOMER_READ]);
    const api = mockApi({
      ...sessionAs(staff),
      'GET /admin/newsletter/subscribers': (config) =>
        apiPage(
          config.params.q ? subscribers.slice(1, 2) : subscribers,
          pageMeta(config.params.q ? 1 : 3, { limit: 25 }),
        ),
    });
    const { router } = renderAt('/admin/newsletter', staff);
    const table = await screen.findByRole('table', { name: 'Newsletter subscribers' });
    expect(within(table).getByText('a@example.com')).toBeInTheDocument();
    expect(within(table).getByText('b@example.com')).toBeInTheDocument();
    expect(within(table).getByText('+8801712345678')).toBeInTheDocument();
    expect(callsTo(api, 'GET /admin/newsletter/subscribers')[0].params).toEqual({
      page: 1,
      limit: 25,
    });
    await user.type(screen.getByRole('searchbox'), 'b@');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(router.state.location.search).toBe('?q=b%40'));
    await waitFor(() => expect(within(table).queryByText('a@example.com')).not.toBeInTheDocument());
    expect(callsTo(api, 'GET /admin/newsletter/subscribers').at(-1).params).toEqual({
      page: 1,
      limit: 25,
      q: 'b@',
    });
  });

  it('says so when there are no subscribers yet', async () => {
    const staff = staffWith([P.CUSTOMER_READ]);
    mockApi({
      ...sessionAs(staff),
      'GET /admin/newsletter/subscribers': () => apiPage([], pageMeta(0, { limit: 25 })),
    });
    renderAt('/admin/newsletter', staff);
    expect(await screen.findByText('No subscribers yet')).toBeInTheDocument();
  });

  it('staff without customer:read see the access state and no menu entry', async () => {
    const staff = staffWith([P.SETTINGS_READ]);
    const api = mockApi({ ...sessionAs(staff) });
    renderAt('/admin/newsletter', staff);
    expect(await screen.findByText("You don't have access")).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Newsletter' })).not.toBeInTheDocument();
    expect(callsTo(api, 'GET /admin/newsletter/subscribers')).toHaveLength(0);
  });
});

describe('admin settings: why shop with us', () => {
  const DEFAULT_ITEMS = DEFAULT_SETTINGS[SETTING_KEYS.HOME_VALUE_PROPS].items;

  it('edits, removes, reorders and adds items; sends the whole list in the new order', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = mockApi({
      ...sessionAs(admin),
      'GET /admin/settings': () => withSections(),
      'PATCH /admin/settings': (config) =>
        withSections({ homeValueProps: { ...config.data.homeValueProps, updatedAt: 'x' } }),
    });
    renderAt('/admin/settings', admin);
    const title = await screen.findByLabelText('Item 1 title');
    expect(title).toHaveValue('Clear delivery costs');
    await user.clear(title);
    await user.type(title, 'Cash on delivery');
    await user.selectOptions(screen.getByLabelText('Item 1 icon'), 'card');
    await user.click(screen.getByRole('button', { name: 'Remove item 4' }));
    await user.click(screen.getByRole('button', { name: 'Move item 3 up' }));
    await user.click(screen.getByRole('button', { name: /Add item/ }));
    await user.type(screen.getByLabelText('Item 4 title'), 'Easy exchange');
    await user.click(screen.getByRole('button', { name: 'Save "Why shop with us"' }));
    await waitFor(() => expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(1));
    expect(callsTo(api, 'PATCH /admin/settings')[0].data).toEqual({
      homeValueProps: {
        items: [
          { ...DEFAULT_ITEMS[0], icon: 'card', title: 'Cash on delivery' },
          DEFAULT_ITEMS[2],
          DEFAULT_ITEMS[1],
          { icon: 'truck', title: 'Easy exchange', body: '' },
        ],
      },
    });
    // At most 4 items: no "Add item" once the list is full.
    expect(screen.queryByRole('button', { name: /Add item/ })).not.toBeInTheDocument();
  });

  it('turns the strip off; an empty title is refused before sending', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = mockApi({
      ...sessionAs(admin),
      'GET /admin/settings': () => withSections(),
      'PATCH /admin/settings': () => withSections({ homeValueProps: { enabled: false } }),
    });
    renderAt('/admin/settings', admin);
    await user.clear(await screen.findByLabelText('Item 2 title'));
    await user.click(screen.getByRole('button', { name: 'Save "Why shop with us"' }));
    expect(await screen.findByText('Enter a title')).toBeVisible();
    expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(0);
    await user.type(screen.getByLabelText('Item 2 title'), '30-day returns');
    await user.click(screen.getByLabelText(/Show "Why shop with us"/));
    await user.click(screen.getByRole('button', { name: 'Save "Why shop with us"' }));
    await waitFor(() => expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(1));
    expect(callsTo(api, 'PATCH /admin/settings')[0].data).toEqual({
      homeValueProps: { enabled: false },
    });
  });

  it('read-only staff see disabled fields without edit buttons', async () => {
    const viewer = staffWith([P.SETTINGS_READ]);
    mockApi({ ...sessionAs(viewer), 'GET /admin/settings': () => withSections() });
    renderAt('/admin/settings', viewer);
    expect(await screen.findByLabelText('Item 1 title')).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Add item/ })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Save "Why shop with us"' }),
    ).not.toBeInTheDocument();
  });
});

describe('admin settings: section menu', () => {
  it('groups the cards, says which home sections are shown and moves to a card', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    mockApi({
      ...sessionAs(admin),
      'GET /admin/settings': () => withSections({ homeNewsletter: { enabled: false } }),
    });
    renderAt('/admin/settings', admin);
    const menu = await screen.findByRole('navigation', { name: 'Settings menu' });
    const promoLink = within(menu).getByRole('button', { name: /Promo banner/ });
    expect(promoLink).toHaveTextContent('On');
    expect(within(menu).getByRole('button', { name: /Newsletter/ })).toHaveTextContent('Off');

    const promoCard = screen
      .getByRole('heading', { name: 'Home page promo banner' })
      .closest('section');
    expect(within(promoCard).getByText('Shown in the shop')).toBeVisible();
    const newsletterCard = screen
      .getByRole('heading', { name: 'Home page newsletter' })
      .closest('section');
    expect(within(newsletterCard).getByText('Hidden')).toBeVisible();
    expect(screen.getByRole('group', { name: 'Home page' })).toContainElement(promoCard);

    await user.click(promoLink);
    expect(promoLink).toHaveAttribute('aria-current', 'true');
    expect(document.getElementById('settings-promo')).toHaveFocus();
  });
});

describe('admin settings: order limit', () => {
  it('shows the defaults, explains the choice and saves only what changed', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = mockApi({
      ...sessionAs(admin),
      'GET /admin/settings': () => withSections(),
      'PATCH /admin/settings': (config) =>
        withSections({ orderLimits: { ...config.data.orderLimits, updatedAt: 'x' } }),
    });
    renderAt('/admin/settings', admin);
    const max = await screen.findByLabelText('Maximum orders');
    expect(max).toHaveValue(2);
    expect(screen.getByLabelText('Time window (hours)')).toHaveValue(24);
    expect(screen.getByRole('radio', { name: /Browser \(recommended\)/ })).toBeChecked();
    const card = screen.getByRole('heading', { name: 'Order limit' }).closest('section');
    expect(within(card).getByText('On')).toBeVisible();
    expect(within(card).getByText(/at most/)).toHaveTextContent(
      'Customers can place at most 2 order(s) in 24 hour(s) per Browser.',
    );

    await user.clear(max);
    await user.type(max, '3');
    await user.click(screen.getByRole('radio', { name: /^Browser and IP address/ }));
    await user.click(screen.getByRole('button', { name: 'Save order limit' }));
    await waitFor(() => expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(1));
    expect(callsTo(api, 'PATCH /admin/settings')[0].data).toEqual({
      orderLimits: { maxOrders: 3, mode: 'both' },
    });
  });

  it('checks the numbers before saving', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = mockApi({ ...sessionAs(admin), 'GET /admin/settings': () => withSections() });
    renderAt('/admin/settings', admin);
    const max = await screen.findByLabelText('Maximum orders');
    await user.clear(max);
    await user.type(max, '0');
    const hours = screen.getByLabelText('Time window (hours)');
    await user.clear(hours);
    await user.type(hours, '200');
    await user.click(screen.getByRole('button', { name: 'Save order limit' }));
    expect(await screen.findByText('At least 1 orders')).toBeVisible();
    expect(screen.getByText('At most 168 hours')).toBeVisible();
    expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(0);
  });
});

describe('admin settings: image optimisation', () => {
  it('is off by default, says when the build does not support it, and saves a change', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = mockApi({
      ...sessionAs(admin),
      'GET /admin/settings': () => withSections(),
      'PATCH /admin/settings': (config) =>
        withSections({ imageOptimization: { ...config.data.imageOptimization, updatedAt: 'x' } }),
    });
    renderAt('/admin/settings', admin);
    const toggle = await screen.findByLabelText(/Optimise shop images/);
    expect(toggle).not.toBeChecked();
    // Tests run without VITE_IMAGE_OPTIMIZER.
    expect(screen.getByText('Not active on this site')).toBeVisible();
    const quality = screen.getByLabelText('Image quality');
    expect(quality).toHaveValue(75);

    await user.click(toggle);
    await user.clear(quality);
    await user.type(quality, '20');
    await user.click(screen.getByRole('button', { name: 'Save image settings' }));
    expect(await screen.findByText('At least 30')).toBeVisible();
    expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(0);

    await user.clear(quality);
    await user.type(quality, '60');
    await user.click(screen.getByRole('button', { name: 'Save image settings' }));
    await waitFor(() => expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(1));
    expect(callsTo(api, 'PATCH /admin/settings')[0].data).toEqual({
      imageOptimization: { enabled: true, quality: 60 },
    });
  });
});

describe('admin settings: Steadfast', () => {
  const status = (extra = {}) =>
    apiResponse({
      steadfast: {
        enabled: false,
        configured: true,
        webhookConfigured: false,
        trackingLinks: false,
        baseUrl: 'https://portal.packzy.com/api/v1',
        webhookPath: '/api/v1/webhooks/steadfast',
        lastCheck: null,
        ...extra,
      },
    });

  it('shows the server setup (never secrets), checks the connection and turns it on', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = mockApi({
      ...sessionAs(admin),
      'GET /admin/settings': () => withSections(),
      'GET /admin/courier/steadfast': () => status(),
      'POST /admin/courier/steadfast/verify': () =>
        apiResponse({
          steadfast: {
            enabled: false,
            configured: true,
            webhookConfigured: false,
            trackingLinks: false,
            baseUrl: 'https://portal.packzy.com/api/v1',
            webhookPath: '/api/v1/webhooks/steadfast',
            lastCheck: { at: '2026-11-30T10:00:00Z', ok: true, message: 'Connected to Steadfast.' },
            balance: 1500,
          },
        }),
      'PATCH /admin/settings': (config) =>
        withSections({ steadfast: { ...config.data.steadfast, lastCheck: null, updatedAt: 'x' } }),
    });
    renderAt('/admin/settings', admin);
    const card = (await screen.findByRole('heading', { name: 'Steadfast' })).closest('section');
    expect(await within(card).findByText('https://portal.packzy.com/api/v1')).toBeInTheDocument();
    expect(within(card).getByText('Missing')).toBeInTheDocument(); // the webhook token
    expect(within(card).getByText(/\/api\/v1\/webhooks\/steadfast/)).toBeInTheDocument();

    await user.click(within(card).getByRole('button', { name: 'Check connection' }));
    expect(await within(card).findByText('৳1,500')).toBeInTheDocument();
    expect(within(card).getByText('Connected to Steadfast.')).toBeInTheDocument();

    await user.click(within(card).getByRole('switch', { name: 'Send orders with Steadfast' }));
    await waitFor(() => expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(1));
    expect(callsTo(api, 'PATCH /admin/settings')[0].data).toEqual({ steadfast: { enabled: true } });
  });

  it('says clearly when the server has no credentials', async () => {
    const admin = staffUser();
    mockApi({
      ...sessionAs(admin),
      'GET /admin/settings': () => withSections(),
      'GET /admin/courier/steadfast': () => status({ configured: false }),
    });
    renderAt('/admin/settings', admin);
    expect(await screen.findByText('Not configured on the server')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check connection' })).toBeDisabled();
  });
});
