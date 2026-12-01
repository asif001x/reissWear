import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { DEFAULT_SETTINGS, SETTING_KEYS } from '@shop/shared/constants/settings';
import {
  apiError,
  apiResponse,
  callsTo,
  mockApi,
  renderRoute,
} from '../../../test/renderRoute.jsx';
import { sessionAs, signedInStaff, staffUser, staffWith } from '../test/fixtures.js';

// /admin/settings against mocked responses shaped like settings.service.js getAdminSettings().

export const storeFixture = (extra = {}) => ({
  storeName: '',
  description: '',
  logo: null,
  announcement: 'Delivery options and fees shown at checkout · 30-day returns',
  footerText: 'Considered essentials.',
  copyright: '',
  supportEmail: '',
  supportPhone: '',
  address: '',
  updatedAt: null,
  updatedBy: null,
  ...extra,
});

export const heroFixture = (extra = {}) => ({
  ...DEFAULT_SETTINGS[SETTING_KEYS.HOME_HERO],
  mode: 'classic',
  intervalSeconds: 5,
  slides: [],
  updatedAt: null,
  updatedBy: null,
  ...extra,
});

const settings = (requireEmailVerification, extra = {}) =>
  apiResponse({
    settings: {
      customerAccounts: {
        requireEmailVerification,
        updatedAt: null,
        updatedBy: null,
        ...extra,
      },
      store: storeFixture(),
      homeHero: heroFixture(),
    },
  });

const render = (user) => renderRoute('/admin/settings', { preloadedState: signedInStaff(user) });

const toggle = () => screen.findByRole('switch', { name: 'Require Email Verification' });
// The "Customer Registration & Security" card (other cards have ON/OFF pills too).
const accountsCard = () =>
  within(
    screen.getByRole('heading', { name: 'Customer Registration & Security' }).closest('section'),
  );

describe('admin settings: email verification', () => {
  it('loads the persisted value (OFF) and describes both states', async () => {
    const admin = staffUser();
    mockApi({ ...sessionAs(admin), 'GET /admin/settings': () => settings(false) });
    render(admin);
    const sw = await toggle();
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(sw).toBeEnabled();
    expect(screen.getByRole('heading', { name: 'Customer Registration & Security' })).toBeVisible();
    expect(accountsCard().getByText('OFF')).toBeInTheDocument();
    expect(screen.getByText(/must verify their email address before accessing/)).toBeVisible();
    expect(screen.getByText(/can use their accounts without verifying/)).toBeVisible();
  });

  it('shows ON with who changed it last', async () => {
    const admin = staffUser();
    mockApi({
      ...sessionAs(admin),
      'GET /admin/settings': () =>
        settings(true, {
          updatedAt: '2026-11-29T10:00:00.000Z',
          updatedBy: { id: 'u1', name: 'Ada Admin' },
          allowGuestCheckout: false,
        }),
    });
    render(admin);
    expect(await toggle()).toHaveAttribute('aria-checked', 'true');
    expect(accountsCard().getByText('ON')).toBeInTheDocument();
    expect(screen.getByText(/by Ada Admin/)).toBeInTheDocument();
  });

  it('confirms, saves and then shows the value the server returned', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = mockApi({
      ...sessionAs(admin),
      'GET /admin/settings': () => settings(false),
      'PATCH /admin/settings': () => settings(true),
    });
    render(admin);
    await user.click(await toggle());
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Turn email verification ON?')).toBeInTheDocument();
    // Nothing is sent before confirming.
    expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(1));
    expect(callsTo(api, 'PATCH /admin/settings')[0].data).toEqual({
      customerAccounts: { requireEmailVerification: true },
    });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    // The dialog closes when the mutation resolves; the cache upsert re-renders the switch a
    // moment later, so wait for it instead of asserting once.
    const sw = await toggle();
    await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'true'), { timeout: 5000 });
    expect(await screen.findByText('Email verification is now ON.')).toBeInTheDocument();
  });

  it('a failed save shows the error and keeps the persisted value', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    mockApi({
      ...sessionAs(admin),
      'GET /admin/settings': () => settings(false),
      'PATCH /admin/settings': () => apiError(500, 'INTERNAL_ERROR', 'Something went wrong'),
    });
    render(admin);
    await user.click(await toggle());
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Turn on' }));
    expect(await within(dialog).findByText('Something went wrong')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(await toggle()).toHaveAttribute('aria-checked', 'false');
  });

  it('a load error offers a retry', async () => {
    const admin = staffUser();
    mockApi({
      ...sessionAs(admin),
      'GET /admin/settings': () => apiError(500, 'INTERNAL_ERROR', 'Something went wrong'),
    });
    render(admin);
    expect(await screen.findByText('Could not load settings')).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('read-only staff (settings:read) see the value but cannot change it', async () => {
    const viewer = staffWith([P.SETTINGS_READ]);
    mockApi({ ...sessionAs(viewer), 'GET /admin/settings': () => settings(true) });
    render(viewer);
    expect(await toggle()).toBeDisabled();
    expect(screen.getByText('You can view these settings but not change them.')).toBeVisible();
  });

  it('staff without settings:read are refused and the API is never called', async () => {
    const support = staffWith([P.ORDER_READ, P.PAYMENT_READ]);
    const api = mockApi({ ...sessionAs(support), 'GET /admin/settings': () => settings(false) });
    render(support);
    expect(await screen.findByText(/You don't have access/)).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(callsTo(api, 'GET /admin/settings')).toHaveLength(0);
  });
});

describe('admin settings: store identity', () => {
  const withStore = (store) =>
    apiResponse({
      settings: {
        customerAccounts: { requireEmailVerification: false, updatedAt: null, updatedBy: null },
        store: storeFixture(store),
        homeHero: heroFixture(),
      },
    });

  it('loads the saved values and sends only the changed fields', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = mockApi({
      ...sessionAs(admin),
      'GET /admin/settings': () => withStore({ storeName: 'Old Shop' }),
      'PATCH /admin/settings': () =>
        withStore({
          storeName: 'Sajeeb Shop',
          supportEmail: 'help@example.com',
          updatedAt: '2026-11-29T10:00:00.000Z',
        }),
    });
    render(admin);
    const name = await screen.findByLabelText('Site title (store name)');
    expect(name).toHaveValue('Old Shop');
    await user.clear(name);
    await user.type(name, 'Sajeeb Shop');
    await user.type(screen.getByLabelText('Support email (optional)'), 'help@example.com');
    await user.click(screen.getByRole('button', { name: 'Save store details' }));
    await waitFor(() => expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(1));
    expect(callsTo(api, 'PATCH /admin/settings')[0].data).toEqual({
      store: { storeName: 'Sajeeb Shop', supportEmail: 'help@example.com' },
    });
    expect(await screen.findByText(/Store details saved/)).toBeInTheDocument();
    expect(await screen.findByLabelText('Site title (store name)')).toHaveValue('Sajeeb Shop');
  });

  it('validates with the shared rules before sending', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = mockApi({ ...sessionAs(admin), 'GET /admin/settings': () => withStore() });
    render(admin);
    await user.type(await screen.findByLabelText('Support email (optional)'), 'not-an-email');
    await user.click(screen.getByRole('button', { name: 'Save store details' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(0);
  });

  it('uploads a logo and saves its id', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = mockApi({
      ...sessionAs(admin),
      'GET /admin/settings': () => withStore(),
      'POST /admin/media': () =>
        apiResponse(
          {
            media: {
              id: 'a0000000000000000000000a',
              url: 'https://cdn.test.example/public/logo.webp',
              width: 200,
              height: 60,
            },
          },
          { status: 201 },
        ),
      'PATCH /admin/settings': () =>
        withStore({
          logo: {
            mediaId: 'a0000000000000000000000a',
            url: 'https://cdn.test.example/public/logo.webp',
            width: 200,
            height: 60,
          },
          updatedAt: '2026-11-29T10:00:00.000Z',
        }),
    });
    render(admin);
    const logo = await screen.findByRole('group', { name: 'Logo' });
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'logo.png', { type: 'image/png' });
    await user.upload(within(logo).getByLabelText('Upload image'), file);
    // The upload succeeded: the uploader now offers to replace the image.
    expect(await within(logo).findByText('Replace image')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save store details' }));
    await waitFor(() => expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(1));
    expect(callsTo(api, 'PATCH /admin/settings')[0].data).toEqual({
      store: { logoId: 'a0000000000000000000000a' },
    });
  });

  it('read-only staff see the values in a disabled form without a save button', async () => {
    const viewer = staffWith([P.SETTINGS_READ]);
    mockApi({ ...sessionAs(viewer), 'GET /admin/settings': () => withStore({ storeName: 'X' }) });
    render(viewer);
    expect(await screen.findByLabelText('Site title (store name)')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save store details' })).not.toBeInTheDocument();
  });
});

describe('admin settings: home page banner', () => {
  const withHero = (homeHero) =>
    apiResponse({
      settings: {
        customerAccounts: { requireEmailVerification: false, updatedAt: null, updatedBy: null },
        store: storeFixture(),
        homeHero: heroFixture(homeHero),
      },
    });
  const image = (n) => ({
    mediaId: `a000000000000000000000${n}0`.slice(0, 24),
    url: `https://cdn.test.example/public/banner-${n}.webp`,
    width: 1600,
    height: 400,
  });
  const savedSlides = [
    { image: image(1), alt: 'Explore the collection', link: '/products' },
    { image: image(2), alt: 'Panjabi', link: '' },
  ];

  it('switches to the slider, uploads an image and saves it with its link', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = mockApi({
      ...sessionAs(admin),
      'GET /admin/settings': () => withHero(),
      'POST /admin/media': () =>
        apiResponse(
          { media: { id: image(1).mediaId, url: image(1).url, width: 1600, height: 400 } },
          { status: 201 },
        ),
      'PATCH /admin/settings': () =>
        withHero({
          mode: 'slider',
          slides: [savedSlides[0]],
          updatedAt: '2026-11-29T10:00:00.000Z',
        }),
    });
    render(admin);
    expect(await screen.findByRole('radio', { name: /Built-in banner/ })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: /Image slider/ }));
    await user.click(screen.getByRole('button', { name: 'Add slide' }));
    const slide = screen.getByRole('listitem', { name: 'Slide 1' });
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'b.png', { type: 'image/png' });
    await user.upload(within(slide).getByLabelText('Upload image'), file);
    expect(await within(slide).findByText('Replace image')).toBeInTheDocument();
    await user.type(within(slide).getByLabelText('Alt text'), 'Explore the collection');
    await user.type(within(slide).getByLabelText('Link (optional)'), '/products');
    await user.click(screen.getByRole('button', { name: 'Save banner' }));
    await waitFor(() => expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(1));
    expect(callsTo(api, 'PATCH /admin/settings')[0].data).toEqual({
      homeHero: {
        mode: 'slider',
        slides: [{ imageId: image(1).mediaId, alt: 'Explore the collection', link: '/products' }],
      },
    });
    expect(await screen.findByText(/Home page banner saved/)).toBeInTheDocument();
  });

  it('reorders slides and sends the whole list in the new order', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = mockApi({
      ...sessionAs(admin),
      'GET /admin/settings': () => withHero({ mode: 'slider', slides: savedSlides }),
      'PATCH /admin/settings': () => withHero({ mode: 'slider', slides: savedSlides }),
    });
    render(admin);
    await user.click(await screen.findByRole('button', { name: 'Move slide 2 up' }));
    await user.click(screen.getByRole('button', { name: 'Save banner' }));
    await waitFor(() => expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(1));
    expect(callsTo(api, 'PATCH /admin/settings')[0].data).toEqual({
      homeHero: {
        slides: [
          { imageId: image(2).mediaId, alt: 'Panjabi', link: '' },
          { imageId: image(1).mediaId, alt: 'Explore the collection', link: '/products' },
        ],
      },
    });
  });

  it('allows at most 5 slides', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    mockApi({ ...sessionAs(admin), 'GET /admin/settings': () => withHero() });
    render(admin);
    await user.click(await screen.findByRole('radio', { name: /Image slider/ }));
    const add = await screen.findByRole('button', { name: 'Add slide' });
    for (let i = 0; i < 5; i += 1) await user.click(add);
    expect(screen.getAllByRole('listitem', { name: /^Slide \d$/ })).toHaveLength(5);
    expect(screen.queryByRole('button', { name: 'Add slide' })).not.toBeInTheDocument();
  });

  it('blocks the slider without images, a slide without an image and outside links', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = mockApi({ ...sessionAs(admin), 'GET /admin/settings': () => withHero() });
    render(admin);
    await user.click(await screen.findByRole('radio', { name: /Image slider/ }));
    await user.click(screen.getByRole('button', { name: 'Save banner' }));
    expect(await screen.findByText('Add at least one image to use the slider')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Add slide' }));
    const slide = screen.getByRole('listitem', { name: 'Slide 1' });
    await user.type(within(slide).getByLabelText('Link (optional)'), 'https://evil.example');
    await user.click(screen.getByRole('button', { name: 'Save banner' }));
    expect(await within(slide).findByText('Upload an image or remove this slide.')).toBeVisible();
    expect(within(slide).getByText(/Use a path inside the shop/)).toBeVisible();
    expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(0);
  });

  it('read-only staff see the banner settings disabled', async () => {
    const viewer = staffWith([P.SETTINGS_READ]);
    mockApi({
      ...sessionAs(viewer),
      'GET /admin/settings': () => withHero({ mode: 'slider', slides: savedSlides }),
    });
    render(viewer);
    expect(await screen.findByRole('radio', { name: /Image slider/ })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save banner' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add slide' })).not.toBeInTheDocument();
  });
});

describe('admin settings: built-in banner', () => {
  const withHero = (homeHero) =>
    apiResponse({
      settings: {
        customerAccounts: { requireEmailVerification: false, updatedAt: null, updatedBy: null },
        store: storeFixture(),
        homeHero: heroFixture(homeHero),
      },
    });

  it('edits the heading, text, buttons and photo and sends only what changed', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const photo = {
      mediaId: 'b0000000000000000000000b',
      url: 'https://cdn.test.example/public/hero.webp',
    };
    const api = mockApi({
      ...sessionAs(admin),
      'GET /admin/settings': () => withHero(),
      'POST /admin/media': () =>
        apiResponse(
          { media: { id: photo.mediaId, url: photo.url, width: 900, height: 1200 } },
          { status: 201 },
        ),
      'PATCH /admin/settings': () =>
        withHero({ title: 'Eid Collection', updatedAt: '2026-11-29T10:00:00.000Z' }),
    });
    render(admin);
    const title = await screen.findByLabelText('Heading');
    expect(title).toHaveValue('Considered essentials, made to last.');
    await user.clear(title);
    await user.type(title, 'Eid Collection');
    const second = screen.getByLabelText('Second button (outlined): text');
    await user.clear(second);
    const first = screen.getByLabelText('First button (dark): link');
    await user.clear(first);
    await user.type(first, '/c/panjabi');
    const uploader = screen.getByRole('group', { name: 'Banner photo' });
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'h.png', { type: 'image/png' });
    await user.upload(within(uploader).getByLabelText('Upload image'), file);
    expect(await within(uploader).findByText('Replace image')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save banner' }));
    await waitFor(() => expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(1));
    expect(callsTo(api, 'PATCH /admin/settings')[0].data).toEqual({
      homeHero: {
        title: 'Eid Collection',
        secondaryCtaLabel: '',
        primaryCtaLink: '/c/panjabi',
        imageId: photo.mediaId,
      },
    });
  });

  it('needs a heading, and a link for a button that has text; links stay in the shop', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = mockApi({ ...sessionAs(admin), 'GET /admin/settings': () => withHero() });
    render(admin);
    await user.clear(await screen.findByLabelText('Heading'));
    await user.clear(screen.getByLabelText('First button (dark): link'));
    const second = screen.getByLabelText('Second button (outlined): link');
    await user.clear(second);
    await user.type(second, 'https://evil.example');
    await user.click(screen.getByRole('button', { name: 'Save banner' }));
    expect(await screen.findByText('Enter a heading')).toBeVisible();
    expect(screen.getByText('Enter the page this button opens')).toBeVisible();
    expect(screen.getByText(/Use a path inside the shop/)).toBeVisible();
    expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(0);
  });
});

describe('admin settings: guest checkout', () => {
  it('shows ON by default and turns it off after confirmation', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = mockApi({
      ...sessionAs(admin),
      'GET /admin/settings': () => settings(false, { allowGuestCheckout: true }),
      'PATCH /admin/settings': () => settings(false, { allowGuestCheckout: false }),
    });
    render(admin);
    const sw = await screen.findByRole('switch', { name: 'Allow Guest Checkout' });
    expect(sw).toHaveAttribute('aria-checked', 'true');
    await user.click(sw);
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Turn guest checkout OFF?')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Turn off' }));
    await waitFor(() => expect(callsTo(api, 'PATCH /admin/settings')).toHaveLength(1));
    expect(callsTo(api, 'PATCH /admin/settings')[0].data).toEqual({
      customerAccounts: { allowGuestCheckout: false },
    });
    expect(await screen.findByText('Guest checkout is now OFF.')).toBeInTheDocument();
    expect(await screen.findByRole('switch', { name: 'Allow Guest Checkout' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  it('read-only staff cannot change it', async () => {
    const viewer = staffWith([P.SETTINGS_READ]);
    mockApi({
      ...sessionAs(viewer),
      'GET /admin/settings': () => settings(false, { allowGuestCheckout: true }),
    });
    render(viewer);
    expect(await screen.findByRole('switch', { name: 'Allow Guest Checkout' })).toBeDisabled();
  });
});
