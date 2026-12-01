import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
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
import {
  CLOTHING,
  HOODIE,
  SOLD_OUT,
  TEE,
  brand,
  cartLine,
  cartResponse,
  guestPriceHandler,
  hoodieDetail,
  listResponse,
  storefrontHandlers,
  teeDetail,
} from './test/fixtures.js';

const products = (api) => callsTo(api, 'GET /products');

function renderStore(path, handlers = {}) {
  const api = mockApi(storefrontHandlers(handlers));
  return { api, ...renderRoute(path) };
}

describe('home page', () => {
  it('shows real categories, featured products and new arrivals (no invented sections)', async () => {
    const { api } = renderStore('/', {
      'GET /products': (config) =>
        listResponse(config.params.featured ? [TEE] : config.params.sold ? [] : [HOODIE, TEE], {
          limit: 4,
        }),
    });
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(await within(nav).findByRole('link', { name: 'Clothing' })).toHaveAttribute(
      'href',
      '/c/clothing',
    );
    const tiles = (await screen.findByRole('heading', { name: 'Shop by category' })).closest(
      'section',
    );
    // Only categories with an image become tiles.
    expect(await within(tiles).findByRole('link', { name: /Clothing/ })).toHaveAttribute(
      'href',
      '/c/clothing',
    );
    expect(within(tiles).queryByRole('link', { name: /Home/ })).not.toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { level: 2, name: "Editor's picks" }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'New arrivals' })).toBeInTheDocument();
    // Nothing has sold yet: no "Best sellers" section.
    await waitFor(() => expect(products(api)).toHaveLength(4));
    expect(screen.queryByRole('heading', { name: 'Best sellers' })).not.toBeInTheDocument();
    expect(products(api).map((c) => c.params)).toEqual(
      expect.arrayContaining([
        { sold: true, sort: 'best-selling', limit: 4 },
        { onSale: true, sort: 'featured', limit: 4 },
        { featured: true, sort: 'newest', limit: 4 },
        { sort: 'newest', limit: 4 },
      ]),
    );
  });

  it('hides "Editor\'s picks" when nothing is featured', async () => {
    renderStore('/', {
      'GET /products': (config) =>
        listResponse(
          config.params.featured || config.params.onSale || config.params.sold ? [] : [TEE],
          { limit: 4 },
        ),
    });
    expect(await screen.findByRole('heading', { name: 'New arrivals' })).toBeInTheDocument();
    await screen.findByRole('link', { name: 'Organic Tee' });
    expect(screen.queryByRole('heading', { name: "Editor's picks" })).not.toBeInTheDocument();
  });
});

describe('home page best sellers', () => {
  it('shows the products that sold most, with a link to the best-selling order', async () => {
    renderStore('/', {
      'GET /products': (config) =>
        listResponse(config.params.sold ? [HOODIE, TEE] : [], { limit: 4 }),
    });
    const section = (
      await screen.findByRole('heading', { level: 2, name: 'Best sellers' })
    ).closest('section');
    const cards = await within(section).findAllByRole('article');
    expect(cards.map((c) => within(c).getAllByRole('link')[0].getAttribute('href'))).toEqual([
      '/products/hoodie',
      '/products/organic-tee',
    ]);
    expect(within(section).getByRole('link', { name: /Shop best sellers/ })).toHaveAttribute(
      'href',
      '/products?sort=best-selling',
    );
    // Not duplicated: the other rails had nothing to show here.
    expect(screen.getAllByRole('heading', { name: 'Best sellers' })).toHaveLength(1);
  });
});

describe('home page flash sale', () => {
  it('shows discounted products above "Shop by category", with a link to all deals', async () => {
    const onSaleTee = { ...TEE, price: 3800, compareAtPrice: 4500 };
    renderStore('/', {
      'GET /products': (config) =>
        listResponse(config.params.onSale ? [onSaleTee] : [HOODIE], { limit: 4 }),
    });
    const heading = await screen.findByRole('heading', { level: 2, name: 'Flash sale' });
    const section = heading.closest('section');
    expect(await within(section).findByRole('link', { name: 'Organic Tee' })).toBeInTheDocument();
    expect(within(section).getByRole('link', { name: /View all deals/ })).toHaveAttribute(
      'href',
      '/products?onSale=true',
    );
    const categories = await screen.findByRole('heading', { name: 'Shop by category' });
    expect(
      heading.compareDocumentPosition(categories) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('hides the flash sale when nothing is discounted', async () => {
    renderStore('/', {
      'GET /products': (config) => listResponse(config.params.onSale ? [] : [TEE], { limit: 4 }),
    });
    expect(await screen.findByRole('heading', { name: 'New arrivals' })).toBeInTheDocument();
    await screen.findAllByRole('link', { name: 'Organic Tee' });
    expect(screen.queryByRole('heading', { name: 'Flash sale' })).not.toBeInTheDocument();
  });
});

describe('product listing', () => {
  it('shows real cards: price ranges, sale/sold-out badges, quick add or "choose options"', async () => {
    const { api } = renderStore('/products');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'All products' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('3 products')).toBeInTheDocument();
    const [tee, hoodie, coat] = screen.getAllByRole('article');
    expect(within(tee).getByText('Acme')).toBeInTheDocument();
    expect(
      within(tee).getByRole('button', { name: 'Add Organic Tee to cart' }),
    ).toBeInTheDocument();
    expect(within(tee).getByRole('button', { name: 'Order Organic Tee now' })).toBeInTheDocument();
    expect(within(hoodie).getByText(/৳88/)).toHaveTextContent(/From ৳88.*to ৳92/);
    expect(
      within(hoodie).getByRole('link', { name: 'Choose options for Heavyweight Hoodie' }),
    ).toHaveAttribute('href', '/products/hoodie');
    expect(
      within(hoodie).getByRole('link', { name: 'Choose options to order Heavyweight Hoodie' }),
    ).toHaveAttribute('href', '/products/hoodie');
    expect(within(coat).getByRole('button', { name: 'Sold out' })).toBeDisabled();
    expect(within(coat).queryByRole('button', { name: /cart|Order/ })).not.toBeInTheDocument();
    expect(tee.querySelector('img')).toHaveAttribute('src', TEE.image.url);
    expect(products(api)[0].params).toEqual({ sort: 'featured', page: 1, limit: 12 });
  });

  it('brand, availability, sort and page go to the URL and the API', async () => {
    const user = userEvent.setup();
    const { api, router } = renderStore('/products', {
      'GET /products': (config) => listResponse([TEE], { page: config.params.page, total: 30 }),
    });
    await screen.findByText('30 products');
    const filters = screen.getByRole('complementary', { name: 'Filters' });
    await user.click(within(filters).getByRole('radio', { name: 'Acme' }));
    await user.click(within(filters).getByRole('checkbox', { name: 'In stock only' }));
    await user.selectOptions(screen.getByLabelText('Sort by'), 'price');
    await waitFor(() =>
      expect(products(api).at(-1).params).toEqual({
        brand: 'acme',
        inStock: true,
        sort: 'price',
        page: 1,
        limit: 12,
      }),
    );
    expect(router.state.location.search).toBe('?brand=acme&inStock=true&sort=price');
    expect(screen.getByRole('button', { name: 'Remove filter: Acme' })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: /Next/ }));
    await waitFor(() => expect(products(api).at(-1).params.page).toBe(2));
    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    await waitFor(() => expect(router.state.location.search).toBe('?sort=price'));
  });

  it('"Best selling" sorts with the API, keeps the filters and paginates', async () => {
    const user = userEvent.setup();
    const { api, router } = renderStore('/products?inStock=true', {
      'GET /products': (config) => listResponse([TEE], { page: config.params.page, total: 30 }),
    });
    await screen.findByText('30 products');
    const sort = screen.getByLabelText('Sort by');
    expect(within(sort).getByRole('option', { name: 'Best selling' })).toBeInTheDocument();
    await user.selectOptions(sort, 'best-selling');
    await waitFor(() =>
      expect(products(api).at(-1).params).toEqual({
        inStock: true,
        sort: 'best-selling',
        page: 1,
        limit: 12,
      }),
    );
    expect(router.state.location.search).toBe('?inStock=true&sort=best-selling');
    await user.click(screen.getByRole('link', { name: /Next/ }));
    await waitFor(() =>
      expect(products(api).at(-1).params).toMatchObject({ sort: 'best-selling', page: 2 }),
    );
  });

  it('a category page: breadcrumbs, subcategories and the subtree filter', async () => {
    const { api } = renderStore('/c/clothing', {
      'GET /categories/clothing': () =>
        apiResponse({ category: { ...CLOTHING, children: CLOTHING.children } }),
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Clothing' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Subcategories' })).toHaveTextContent('Tops');
    await waitFor(() => expect(products(api)[0].params).toMatchObject({ category: 'clothing' }));
  });

  it('a brand page filters by that brand', async () => {
    const { api } = renderStore('/brands/acme', {
      'GET /brands/acme': () => apiResponse({ brand: brand('Acme', 'acme') }),
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Acme' })).toBeInTheDocument();
    await waitFor(() => expect(products(api)[0].params).toMatchObject({ brand: 'acme' }));
    // The brand cannot be removed on its own page.
    expect(screen.queryByRole('radio', { name: 'All brands' })).not.toBeInTheDocument();
  });

  it('unknown categories and brands show a not-found page without listing products', async () => {
    const { api } = renderStore('/c/nope', {
      'GET /categories/nope': () =>
        apiError(404, 'CATEGORY_NOT_FOUND', 'This category does not exist.'),
    });
    expect(await screen.findByRole('heading', { name: 'Category not found' })).toBeInTheDocument();
    await waitFor(() => expect(products(api).length).toBeLessThanOrEqual(1));
  });

  it('shows a skeleton while loading', async () => {
    renderStore('/products', {
      'GET /products': () =>
        new Promise((resolve) => setTimeout(() => resolve(listResponse([TEE])), 300)),
    });
    expect(await screen.findByText('Loading products…')).toBeInTheDocument();
    expect(await screen.findByText('1 product')).toBeInTheDocument();
    expect(screen.queryByText('Loading products…')).not.toBeInTheDocument();
  });

  it('empty and error states', async () => {
    const user = userEvent.setup();
    let state = 'error';
    renderStore('/products?minPrice=30000', {
      'GET /products': () =>
        state === 'error'
          ? apiError(500, 'INTERNAL_ERROR', 'Something went wrong')
          : listResponse([]),
    });
    expect(await screen.findByText("Couldn't load products")).toBeInTheDocument();
    state = 'empty';
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('No products found')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
  });
});

describe('search', () => {
  it('asks nothing until there is a query; offers real category links', async () => {
    const { api } = renderStore('/search');
    expect(await screen.findByText(/what are you looking for/i)).toBeInTheDocument();
    const categories = (await screen.findByRole('heading', { name: 'Shop by category' }))
      .parentElement;
    expect(within(categories).getByRole('link', { name: 'Home' })).toHaveAttribute(
      'href',
      '/c/home',
    );
    expect(products(api)).toHaveLength(0);
  });

  it('searches on the server, by relevance, and shows the count', async () => {
    const { api } = renderStore('/search?q=tee', { 'GET /products': () => listResponse([TEE]) });
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Results for “tee”');
    expect(await screen.findByText('1 product')).toBeInTheDocument();
    expect(products(api)[0].params).toEqual({ q: 'tee', sort: 'relevance', page: 1, limit: 12 });
  });

  it('typing searches after a pause, once per pause, replacing the history entry', async () => {
    const user = userEvent.setup();
    const { api, router } = renderStore('/search', {
      'GET /products': () => listResponse([HOODIE]),
    });
    const box = (await screen.findAllByRole('searchbox', { name: 'Search products' })).at(-1);
    await user.type(box, 'h');
    await new Promise((r) => setTimeout(r, 500));
    expect(router.state.location.search).toBe(''); // one character: no search
    await user.type(box, 'oodie');
    await waitFor(() => expect(router.state.location.search).toBe('?q=hoodie'), { timeout: 2000 });
    expect(router.state.historyAction).toBe('REPLACE');
    await screen.findByText('1 product');
    expect(products(api).map((c) => c.params.q)).toEqual(['hoodie']);
    expect(box).toHaveFocus();
  });

  it('no results', async () => {
    renderStore('/search?q=submarine', { 'GET /products': () => listResponse([]) });
    expect(await screen.findByText('No results for “submarine”')).toBeInTheDocument();
  });

  it('the header search navigates to the results page', async () => {
    const user = userEvent.setup();
    const { router } = renderStore('/products');
    await screen.findByRole('heading', { level: 1, name: 'All products' });
    const [headerSearch] = screen.getAllByRole('searchbox', { name: 'Search products' });
    await user.type(headerSearch, 'coat{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/search'));
    expect(router.state.location.search).toBe('?q=coat');
  });
});

describe('product details', () => {
  const detail = (p) => ({ [`GET /products/${p.slug}`]: () => apiResponse({ product: p }) });
  const related = (slug, items = [SOLD_OUT]) => ({
    [`GET /products/${slug}/related`]: () => apiResponse({ products: items }),
  });

  it('a simple product: price, sale, SKU, availability, description, gallery and related', async () => {
    const user = userEvent.setup();
    renderStore('/products/organic-tee', { ...detail(teeDetail()), ...related('organic-tee') });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Organic Tee' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Save 16%')).toBeInTheDocument();
    expect(screen.getByText('SKU: ORGANIC-TEE-1')).toBeInTheDocument();
    expect(screen.getByText('In stock, ready to ship')).toBeInTheDocument();
    // Description and Shipping & Returns are tabs under the product.
    const descriptionTab = screen.getByRole('tab', { name: 'Description' });
    expect(descriptionTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent(/Knitted from organic cotton/);
    await user.click(screen.getByRole('tab', { name: 'Shipping & returns' }));
    expect(screen.getByRole('tabpanel')).not.toHaveTextContent(/Knitted/);
    await user.keyboard('{ArrowLeft}');
    expect(descriptionTab).toHaveFocus();
    expect(descriptionTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent(
      'HomeClothingTopsOrganic Tee',
    );
    expect(screen.getByAltText('Organic Tee front')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next image' }));
    expect(screen.getByAltText('Organic Tee back')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show image 1 of 2' }));
    expect(screen.getByAltText('Organic Tee front')).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { level: 2, name: 'You may also like' }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Wool Coat' })).toBeInTheDocument();
  });

  it('Add to Cart: stays on the page, says so, and merges a repeated variant into one line', async () => {
    const user = userEvent.setup();
    const { api, router, store } = renderStore('/products/organic-tee', {
      ...detail(teeDetail()),
      ...related('organic-tee', []),
      'POST /cart/price': guestPriceHandler,
    });
    await screen.findByRole('heading', { level: 1, name: 'Organic Tee' });
    await user.click(screen.getByRole('button', { name: 'Increase quantity' }));
    await user.click(screen.getByRole('button', { name: 'Add to Cart' }));
    const message = (await screen.findByText('Added to your cart')).closest('[role="status"]');
    expect(message).toHaveTextContent('2 × Organic Tee');
    expect(within(message).getByRole('link', { name: 'View cart' })).toHaveAttribute(
      'href',
      '/cart',
    );
    // Still on the product page; the drawer does not cover it.
    expect(router.state.location.pathname).toBe('/products/organic-tee');
    expect(screen.queryByRole('dialog', { name: /Your bag/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bag, 2 items' })).toBeInTheDocument();

    // The same variant again: its quantity goes up, no second line.
    await user.click(screen.getByRole('button', { name: 'Add to Cart' }));
    expect(await screen.findByRole('button', { name: 'Bag, 4 items' })).toBeInTheDocument();
    expect(store.getState().cart.lines).toEqual([
      { slug: 'organic-tee', sku: 'ORGANIC-TEE-1', quantity: 4 },
    ]);

    // Guests only send what they chose; the server prices it.
    await user.click(screen.getByRole('button', { name: 'Bag, 4 items' }));
    const bag = await screen.findByRole('dialog', { name: 'Your bag (4)' });
    expect(await within(bag).findAllByText('৳152')).not.toHaveLength(0);
    expect(callsTo(api, 'POST /cart/price').at(-1).data).toEqual({
      items: [{ slug: 'organic-tee', sku: 'ORGANIC-TEE-1', quantity: 4 }],
    });
  });

  it('keeps existing items and refuses more than the stock allows', async () => {
    const user = userEvent.setup();
    mockApi(storefrontHandlers({ ...detail(hoodieDetail()), ...related('hoodie', []) }));
    const { store } = renderRoute('/products/hoodie?sku=H-M-BLUE', {
      preloadedState: {
        cart: {
          lines: [{ slug: 'organic-tee', sku: 'ORGANIC-TEE-1', quantity: 1 }],
          isOpen: false,
        },
      },
    });
    await screen.findByText('Only 2 left in stock');
    await user.click(screen.getByRole('button', { name: 'Increase quantity' }));
    await user.click(screen.getByRole('button', { name: 'Add to Cart' }));
    await screen.findByText('Added to your cart');
    // Two more would be four: refused, nothing changes.
    await user.click(screen.getByRole('button', { name: 'Add to Cart' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your bag already holds the most you can buy of this item (2).',
    );
    expect(screen.queryByText('Added to your cart')).not.toBeInTheDocument();
    expect(store.getState().cart.lines).toEqual([
      { slug: 'organic-tee', sku: 'ORGANIC-TEE-1', quantity: 1 },
      { slug: 'hoodie', sku: 'H-M-BLUE', quantity: 2 },
    ]);
  });

  it('Order Now adds to the bag and goes straight to checkout (guest)', async () => {
    const user = userEvent.setup();
    const { router, store } = renderStore('/products/organic-tee', {
      ...detail(teeDetail()),
      ...related('organic-tee', []),
    });
    await screen.findByRole('heading', { level: 1, name: 'Organic Tee' });
    const scrollTo = vi.spyOn(window, 'scrollTo');
    await user.click(screen.getByRole('button', { name: 'Order Now' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/checkout'));
    // Checkout opens at the top, not where the product page was scrolled to.
    await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith(0, 0));
    expect(store.getState().cart.lines).toEqual([
      { slug: 'organic-tee', sku: 'ORGANIC-TEE-1', quantity: 1 },
    ]);
  });

  it('signed-in customer: both buttons use the server cart; a refusal is shown, not skipped', async () => {
    const user = userEvent.setup();
    const ada = customerUser();
    let refuse = false;
    const api = mockApi(
      storefrontHandlers({
        ...detail(teeDetail()),
        ...related('organic-tee', []),
        'GET /auth/session': () => sessionResponse(ada),
        'GET /cart': () => cartResponse([]),
        'POST /cart/items': ({ data }) =>
          refuse
            ? apiError(409, 'INSUFFICIENT_STOCK', 'Only 1 left in stock')
            : cartResponse([cartLine({ quantity: data.quantity })]),
      }),
    );
    const { router } = renderRoute('/products/organic-tee', { preloadedState: signedInAs(ada) });
    await screen.findByRole('heading', { level: 1, name: 'Organic Tee' });
    await user.click(screen.getByRole('button', { name: 'Add to Cart' }));
    expect(await screen.findByText('Added to your cart')).toBeInTheDocument();
    expect(callsTo(api, 'POST /cart/items')[0].data).toEqual({
      slug: 'organic-tee',
      sku: 'ORGANIC-TEE-1',
      quantity: 1,
    });

    refuse = true;
    await user.click(screen.getByRole('button', { name: 'Order Now' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Only 1 left in stock');
    expect(router.state.location.pathname).toBe('/products/organic-tee');

    refuse = false;
    await user.click(screen.getByRole('button', { name: 'Order Now' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/checkout'));
    expect(callsTo(api, 'POST /cart/items')).toHaveLength(3);
  });

  it('variant selection only offers real combinations and follows price, stock and image', async () => {
    const user = userEvent.setup();
    const { router } = renderStore('/products/hoodie', {
      ...detail(hoodieDetail()),
      ...related('hoodie', []),
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Heavyweight Hoodie' }),
    ).toBeInTheDocument();
    // Starts on the first variant in stock.
    expect(screen.getByRole('radio', { name: 'S' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Red' })).toBeChecked();
    expect(screen.getByText('SKU: H-S-RED')).toBeInTheDocument();
    // With S chosen there is no Blue variant: Blue is marked, but still leads to a real one.
    const blue = screen.getByRole('radio', { name: /^Blue/ });
    expect(blue).toHaveAccessibleName('Blue (changes the other options)');
    expect(blue).toBeEnabled();

    await user.click(blue);
    // S-Blue does not exist: the selection moves to a real Blue variant.
    expect(screen.getByRole('radio', { name: 'M' })).toBeChecked();
    expect(screen.getByText('SKU: H-M-BLUE')).toBeInTheDocument();
    expect(screen.getByText('৳92')).toBeInTheDocument();
    expect(screen.getByText('Only 2 left in stock')).toBeInTheDocument();
    expect(screen.getAllByAltText('Blue hoodie')[0]).toHaveAttribute(
      'src',
      'https://cdn.test.example/public/hoodie-blue.webp',
    );
    expect(router.state.location.search).toBe('?sku=H-M-BLUE');

    await user.click(screen.getByRole('radio', { name: /^Red/ }));
    expect(screen.getByText('SKU: H-M-RED')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^M/ })).toHaveAccessibleName('M (sold out)');
    expect(screen.getByRole('button', { name: 'Sold out' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Add to Cart' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Order Now' })).not.toBeInTheDocument();
  });

  it('a SKU in the URL preselects its variant; an unknown SKU is ignored', async () => {
    const first = renderStore('/products/hoodie?sku=H-L-BLUE', {
      ...detail(hoodieDetail()),
      ...related('hoodie', []),
    });
    expect(await screen.findByText('SKU: H-L-BLUE')).toBeInTheDocument();
    first.unmount();
    first.api.mockRestore();
    renderStore('/products/hoodie?sku=NOT-REAL', {
      ...detail(hoodieDetail()),
      ...related('hoodie', []),
    });
    expect(await screen.findByText('SKU: H-S-RED')).toBeInTheDocument();
  });

  it('not-found and error states', async () => {
    const user = userEvent.setup();
    const first = renderStore('/products/gone', {
      'GET /products/gone': () =>
        apiError(404, 'PRODUCT_NOT_FOUND', 'This product does not exist.'),
    });
    expect(await screen.findByRole('heading', { name: 'Product not found' })).toBeInTheDocument();
    first.unmount();
    first.api.mockRestore();
    let fail = true;
    renderStore('/products/organic-tee', {
      'GET /products/organic-tee': () =>
        fail
          ? apiError(500, 'INTERNAL_ERROR', 'Something went wrong')
          : apiResponse({ product: teeDetail() }),
      ...related('organic-tee', []),
    });
    expect(await screen.findByText("Couldn't load this product")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Organic Tee' }),
    ).toBeInTheDocument();
  });
});

describe('bag', () => {
  it('Order Now on a card adds the item and goes to checkout', async () => {
    const user = userEvent.setup();
    const { router, store } = renderStore('/products');
    await user.click(await screen.findByRole('button', { name: 'Order Organic Tee now' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/checkout'));
    expect(store.getState().cart.lines).toEqual([
      { slug: 'organic-tee', sku: 'ORGANIC-TEE-1', quantity: 1 },
    ]);
  });

  it('a product that is no longer available stays visible but is not priced', async () => {
    const user = userEvent.setup();
    renderStore('/products', {
      'POST /cart/price': (config) => guestPriceHandler(config, { unavailable: ['ORGANIC-TEE-1'] }),
    });
    await user.click(await screen.findByRole('button', { name: 'Add Organic Tee to cart' }));
    const bag = await screen.findByRole('dialog', { name: 'Your bag (1)' });
    expect(await within(bag).findByText('This item is no longer available.')).toBeInTheDocument();
    expect(within(bag).getByText('৳0')).toBeInTheDocument();
    expect(within(bag).getByRole('button', { name: 'Review bag' })).toBeInTheDocument();
    await user.click(within(bag).getByRole('button', { name: /Remove .* from bag/ }));
    expect(await within(bag).findByText('Your bag is empty')).toBeInTheDocument();
  });
});
