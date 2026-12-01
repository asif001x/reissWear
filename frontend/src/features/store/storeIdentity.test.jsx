import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, apiResponse, mockApi, renderRoute } from '../../test/renderRoute.jsx';
import { listResponse, storefrontHandlers } from '../catalog/test/fixtures.js';

// The storefront shows the store identity edited in /admin/settings (GET /settings/public).

const store = (extra = {}) => ({
  storeName: '',
  description: '',
  logo: null,
  announcement: '',
  footerText: '',
  copyright: '',
  supportEmail: '',
  supportPhone: '',
  address: '',
  ...extra,
});

const renderHome = (settingsHandler) => {
  mockApi(
    storefrontHandlers({
      'GET /products': () => listResponse([], { limit: 4 }),
      'GET /settings/public': settingsHandler,
    }),
  );
  return renderRoute('/');
};

describe('store identity on the storefront', () => {
  it('shows the admin’s name, announcement, footer, contact and copyright, and the page title', async () => {
    renderHome(() =>
      apiResponse({
        store: store({
          storeName: 'Sajeeb Shop',
          description: 'Everyday essentials.',
          announcement: 'Free delivery in Dhaka',
          shippingTitle: 'Delivery & returns',
          shippingText: 'Dhaka: 1–2 days.\nReturns within 7 days.',
          footerText: 'Made with care.\nQuality first.',
          copyright: '© 2026 Sajeeb Shop Ltd.',
          supportEmail: 'help@example.com',
          supportPhone: '+880 1700-000000',
          address: 'Dhaka 1207',
        }),
      }),
    );
    expect(await screen.findByText('Free delivery in Dhaka')).toBeInTheDocument();
    const header = screen.getByRole('banner');
    expect(within(header).getByRole('link', { name: 'Sajeeb Shop' })).toHaveAttribute('href', '/');
    const footer = screen.getByRole('contentinfo');
    expect(within(footer).getByText(/Made with care\./)).toBeInTheDocument();
    expect(within(footer).getByRole('link', { name: 'help@example.com' })).toHaveAttribute(
      'href',
      'mailto:help@example.com',
    );
    expect(within(footer).getByRole('link', { name: '+880 1700-000000' })).toHaveAttribute(
      'href',
      'tel:+8801700000000',
    );
    expect(within(footer).getByText('Dhaka 1207')).toBeInTheDocument();
    expect(within(footer).getByRole('heading', { name: 'Delivery & returns' })).toBeVisible();
    expect(within(footer).getByText('Dhaka: 1–2 days.')).toBeInTheDocument();
    expect(within(footer).getByText('Returns within 7 days.')).toBeInTheDocument();
    expect(within(footer).getByText('© 2026 Sajeeb Shop Ltd.')).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Sajeeb Shop'));
    expect(document.querySelector('meta[name="description"]')).toHaveAttribute(
      'content',
      'Everyday essentials.',
    );
  });

  it('hides the shipping & returns column when its text is empty', async () => {
    renderHome(() => apiResponse({ store: store({ storeName: 'Sajeeb Shop', shippingText: '' }) }));
    const footer = await screen.findByRole('contentinfo');
    await waitFor(() =>
      expect(within(footer).getByRole('link', { name: 'Sajeeb Shop' })).toBeInTheDocument(),
    );
    expect(within(footer).queryByRole('heading', { name: /returns/i })).not.toBeInTheDocument();
  });

  it('shows the logo instead of the text name, with the store name as its alt text', async () => {
    renderHome(() =>
      apiResponse({
        store: store({
          storeName: 'Sajeeb Shop',
          logo: {
            mediaId: 'm1',
            url: 'https://cdn.test.example/public/logo.webp',
            width: 200,
            height: 60,
          },
        }),
      }),
    );
    const header = screen.getByRole('banner');
    const logo = await within(header).findByRole('img', { name: 'Sajeeb Shop' });
    expect(logo).toHaveAttribute('src', 'https://cdn.test.example/public/logo.webp');
  });

  it('an empty announcement hides the bar; the copyright falls back to the year and name', async () => {
    renderHome(() => apiResponse({ store: store({ storeName: 'Sajeeb Shop' }) }));
    const footer = screen.getByRole('contentinfo');
    expect(
      await within(footer).findByText(`© ${new Date().getFullYear()} Sajeeb Shop.`),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Delivery options and fees shown at checkout/),
    ).not.toBeInTheDocument();
  });

  it('falls back to the built-in defaults when the settings cannot be loaded', async () => {
    renderHome(() => apiError(500, 'INTERNAL_ERROR', 'down'));
    expect(
      await screen.findByText('Delivery options and fees shown at checkout · 30-day returns'),
    ).toBeInTheDocument();
    expect(within(screen.getByRole('banner')).getByRole('link', { name: 'Shop' })).toBeVisible();
  });
});

describe('home page banner', () => {
  const image = (n) => ({
    mediaId: `a000000000000000000000${n}0`,
    url: `https://cdn.test.example/public/banner-${n}.webp`,
    width: 1600,
    height: 400,
  });
  const slider =
    (slides, extra = {}) =>
    () =>
      apiResponse({
        store: store({ storeName: 'Sajeeb Shop' }),
        homeHero: { mode: 'slider', intervalSeconds: 5, slides, ...extra },
      });
  const twoSlides = [
    { image: image(1), alt: 'Explore the collection', link: '/products?sort=newest' },
    { image: image(2), alt: 'Panjabi collection', link: '' },
  ];
  const visibleSlide = () =>
    screen
      .getAllByRole('group', { hidden: true })
      .find((g) => g.getAttribute('aria-roledescription') === 'slide' && !g.hasAttribute('inert'));

  afterEach(() => vi.useRealTimers());

  it('the built-in banner by default', async () => {
    renderHome(() =>
      apiResponse({
        store: store(),
        homeHero: { mode: 'classic', intervalSeconds: 5, slides: [] },
      }),
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: /considered essentials/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Featured' })).not.toBeInTheDocument();
  });

  it('shows the admin’s images instead, with links, and changes them automatically', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderHome(slider(twoSlides));
    const banner = await screen.findByRole('region', { name: 'Featured' });
    expect(
      screen.queryByRole('heading', { name: /considered essentials/i }),
    ).not.toBeInTheDocument();
    expect(
      within(banner).getByRole('heading', { level: 1, name: 'Sajeeb Shop' }),
    ).toBeInTheDocument();
    expect(
      within(visibleSlide()).getByRole('img', { name: 'Explore the collection' }),
    ).toBeVisible();
    expect(within(visibleSlide()).getByRole('link')).toHaveAttribute(
      'href',
      '/products?sort=newest',
    );
    expect(banner).toHaveStyle({ aspectRatio: '1600 / 400' });

    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(
      within(visibleSlide()).getByRole('img', { name: 'Panjabi collection' }),
    ).toBeInTheDocument();
    expect(within(visibleSlide()).queryByRole('link')).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(
      within(visibleSlide()).getByRole('img', { name: 'Explore the collection' }),
    ).toBeInTheDocument();
  });

  it('can be paused and moved by hand', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderHome(slider(twoSlides));
    await screen.findByRole('region', { name: 'Featured' });
    await user.click(screen.getByRole('button', { name: 'Pause the slideshow' }));
    // Moving the pointer away: still paused by the button.
    await user.unhover(screen.getByRole('region', { name: 'Featured' }));
    await act(() => vi.advanceTimersByTimeAsync(12000));
    expect(
      within(visibleSlide()).getByRole('img', { name: 'Explore the collection' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show image 2' }));
    expect(
      within(visibleSlide()).getByRole('img', { name: 'Panjabi collection' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next image' }));
    expect(
      within(visibleSlide()).getByRole('img', { name: 'Explore the collection' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play the slideshow' })).toBeInTheDocument();
  });

  it('the built-in banner shows the admin’s heading, text, buttons and photo', async () => {
    renderHome(() =>
      apiResponse({
        store: store(),
        homeHero: {
          mode: 'classic',
          intervalSeconds: 5,
          slides: [],
          eyebrow: '',
          title: 'Eid Collection',
          body: 'Cotton and silk panjabi.',
          image: {
            mediaId: 'b1',
            url: 'https://cdn.test.example/public/hero.webp',
            width: 900,
            height: 1200,
          },
          imageAlt: 'A green panjabi',
          primaryCtaLabel: 'Shop panjabi',
          primaryCtaLink: '/c/panjabi',
          secondaryCtaLabel: '',
          secondaryCtaLink: '',
        },
      }),
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Eid Collection' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Cotton and silk panjabi.')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'A green panjabi' })).toHaveAttribute(
      'src',
      'https://cdn.test.example/public/hero.webp',
    );
    expect(screen.getByRole('link', { name: 'Shop panjabi' })).toHaveAttribute(
      'href',
      '/c/panjabi',
    );
    expect(screen.queryByRole('link', { name: 'Explore clothing' })).not.toBeInTheDocument();
    expect(screen.queryByText('The Autumn Edit')).not.toBeInTheDocument();
  });

  it('one image: no slideshow controls', async () => {
    renderHome(slider([twoSlides[0]]));
    await screen.findByRole('region', { name: 'Featured' });
    expect(screen.queryByRole('button', { name: 'Next image' })).not.toBeInTheDocument();
  });

  it('a slider with no images shows the built-in banner', async () => {
    renderHome(slider([]));
    expect(
      await screen.findByRole('heading', { level: 1, name: /considered essentials/i }),
    ).toBeInTheDocument();
  });
});
