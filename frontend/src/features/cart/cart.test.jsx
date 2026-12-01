import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  apiError,
  callsTo,
  customerUser,
  mockApi,
  renderRoute,
  sessionResponse,
  signedInAs,
} from '../../test/renderRoute.jsx';
import { cartBody, cartLine, storefrontHandlers } from '../catalog/test/fixtures.js';
import { apiResponse } from '../../test/renderRoute.jsx';
import { loadBag, persistBag, saveBag } from './bagStorage.js';
import { createStore } from '../../app/store.js';
import { itemAdded } from './cartSlice.js';

const ada = customerUser();
const tee = cartLine({ id: 'l1', quantity: 2, lineTotal: 7600 });
const hoodie = cartLine({
  id: 'l2',
  slug: 'hoodie',
  sku: 'H-S-RED',
  name: 'Heavyweight Hoodie',
  variantLabel: 'S / Red',
  optionValues: { Size: 'S', Color: 'Red' },
  unitPrice: 8800,
  lineTotal: 8800,
});

/** A signed-in customer with a server cart the handlers below keep in memory. */
function customerApi(initial = [tee, hoodie], extra = {}) {
  let lines = initial.map((l) => ({ ...l }));
  const respond = () => apiResponse({ cart: cartBody(lines) });
  const api = mockApi(
    storefrontHandlers({
      'GET /auth/session': () => sessionResponse(ada),
      'GET /cart': respond,
      'PATCH /cart/items/l1': ({ data }) => {
        lines = lines.map((l) =>
          l.id === 'l1'
            ? { ...l, quantity: data.quantity, lineTotal: l.unitPrice * data.quantity }
            : l,
        );
        return respond();
      },
      'DELETE /cart/items/l2': () => {
        lines = lines.filter((l) => l.id !== 'l2');
        return respond();
      },
      'DELETE /cart': () => {
        lines = [];
        return respond();
      },
      ...extra,
    }),
  );
  return api;
}

const renderAs = (path) => renderRoute(path, { preloadedState: signedInAs(ada) });
const bagButton = () => screen.getByRole('button', { name: /^Bag, / });

describe('cart page (signed-in customer)', () => {
  it('shows server prices, totals and the real count in the header', async () => {
    customerApi();
    renderAs('/cart');
    expect(await screen.findByRole('link', { name: 'Heavyweight Hoodie' })).toBeInTheDocument();
    expect(screen.getByText('S / Red')).toBeInTheDocument();
    expect(screen.getByText('SKU H-S-RED')).toBeInTheDocument();
    expect(screen.getByText('Subtotal (3 items)')).toBeInTheDocument();
    expect(screen.getByText('৳164')).toBeInTheDocument();
    await waitFor(() => expect(bagButton()).toHaveAccessibleName('Bag, 3 items'));
    expect(screen.getByRole('button', { name: 'Order Now' })).toBeEnabled();
  });

  it('changes quantities, removes items and clears the cart through the API', async () => {
    const user = userEvent.setup();
    const api = customerApi();
    renderAs('/cart');
    const teeQty = await screen.findByRole('group', { name: 'Quantity of Organic Tee' });
    await user.click(within(teeQty).getByRole('button', { name: 'Increase quantity' }));
    expect(callsTo(api, 'PATCH /cart/items/l1')[0].data).toEqual({ quantity: 3 });
    expect(await screen.findByText('Subtotal (4 items)')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove Heavyweight Hoodie from bag' }));
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Heavyweight Hoodie' })).not.toBeInTheDocument(),
    );

    await user.click(screen.getByRole('button', { name: 'Clear bag' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Clear your bag?' });
    await user.click(within(dialog).getByRole('button', { name: 'Clear bag' }));
    expect(await screen.findByText('Your bag is empty')).toBeInTheDocument();
    expect(callsTo(api, 'DELETE /cart')).toHaveLength(1);
  });

  it('shows a refused change (not enough stock) on the line', async () => {
    const user = userEvent.setup();
    customerApi([tee], {
      'PATCH /cart/items/l1': () => apiError(409, 'INSUFFICIENT_STOCK', 'Only 2 left in stock'),
    });
    renderAs('/cart');
    const teeQty = await screen.findByRole('group', { name: 'Quantity of Organic Tee' });
    await user.click(within(teeQty).getByRole('button', { name: 'Increase quantity' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Only 2 left in stock');
  });

  it('warns about stock and price changes and blocks checkout until they are resolved', async () => {
    const user = userEvent.setup();
    let reviewed = false;
    const short = {
      ...tee,
      quantity: 4,
      maxQuantity: 2,
      issues: [
        {
          code: 'insufficient_stock',
          message: 'Only 2 left: lower the quantity to continue.',
          available: 2,
        },
      ],
    };
    const repriced = {
      ...hoodie,
      unitPrice: 9200,
      lineTotal: 9200,
      issues: [
        {
          code: 'price_changed',
          message: 'The price has gone up.',
          previousPrice: 8800,
          currentPrice: 9200,
        },
      ],
    };
    const api = customerApi([short, repriced], {
      'GET /cart': () =>
        apiResponse({
          cart: cartBody(reviewed ? [{ ...tee }, { ...repriced, issues: [] }] : [short, repriced]),
        }),
      'POST /cart/revalidate': () => {
        reviewed = true;
        return apiResponse({ cart: cartBody([{ ...tee }, { ...repriced, issues: [] }]) });
      },
    });
    renderAs('/cart');
    expect(
      await screen.findByText('Only 2 left: lower the quantity to continue.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/The price has gone up\. \(was ৳88, now ৳92\)/)).toBeInTheDocument();
    expect(screen.getByRole('alert', { name: '' })).toHaveTextContent(
      "Some items can't be ordered",
    );
    expect(screen.getByRole('button', { name: 'Order Now' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Accept new prices' }));
    expect(callsTo(api, 'POST /cart/revalidate')).toHaveLength(1);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Order Now' })).toBeEnabled());
  });

  it('loading, error with retry, empty state and checkout navigation', async () => {
    const user = userEvent.setup();
    let fail = true;
    customerApi([tee], {
      'GET /cart': async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return fail
          ? apiError(500, 'INTERNAL_ERROR', 'Something went wrong')
          : apiResponse({ cart: cartBody([tee]) });
      },
      'POST /checkout/quote': () => apiError(500, 'INTERNAL_ERROR', 'not under test'),
    });
    const { router } = renderAs('/cart');
    expect(await screen.findByRole('status', { name: 'Loading your bag' })).toBeInTheDocument();
    expect(await screen.findByText("Couldn't load your bag")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: /try again/i }));
    await user.click(await screen.findByRole('button', { name: 'Order Now' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/checkout'));
  });

  it('an empty server cart shows the empty state', async () => {
    customerApi([]);
    renderAs('/cart');
    expect(await screen.findByText('Your bag is empty')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Continue shopping' })).toHaveAttribute(
      'href',
      '/products',
    );
  });
});

describe('guest bag', () => {
  it('merges the guest bag into the server cart after sign-in, then empties it', async () => {
    const api = customerApi([], {
      'POST /cart/merge': ({ data }) =>
        apiResponse({ cart: cartBody([{ ...tee, quantity: data.items[0].quantity }]) }),
    });
    const { store } = renderRoute('/cart', {
      preloadedState: {
        ...signedInAs(ada),
        cart: {
          lines: [{ slug: 'organic-tee', sku: 'ORGANIC-TEE-1', quantity: 2 }],
          isOpen: false,
        },
      },
    });
    await waitFor(() => expect(callsTo(api, 'POST /cart/merge')).toHaveLength(1));
    expect(callsTo(api, 'POST /cart/merge')[0].data).toEqual({
      items: [{ slug: 'organic-tee', sku: 'ORGANIC-TEE-1', quantity: 2 }],
    });
    await waitFor(() => expect(store.getState().cart.lines).toEqual([]));
    expect(await screen.findByRole('link', { name: 'Organic Tee' })).toBeInTheDocument();
  });

  it('guests can order from the cart page', async () => {
    mockApi(
      storefrontHandlers({
        'POST /cart/price': () => apiResponse({ cart: cartBody([cartLine()]) }),
      }),
    );
    renderRoute('/cart', {
      preloadedState: {
        cart: {
          lines: [{ slug: 'organic-tee', sku: 'ORGANIC-TEE-1', quantity: 1 }],
          isOpen: false,
        },
      },
    });
    expect(await screen.findByRole('button', { name: 'Order Now' })).toBeEnabled();
  });

  it('is kept in storage without prices, and malformed data is ignored', () => {
    const memory = new Map();
    const storage = {
      getItem: (k) => memory.get(k) ?? null,
      setItem: (k, v) => memory.set(k, v),
      removeItem: (k) => memory.delete(k),
    };
    const store = createStore();
    persistBag(store, storage);
    store.dispatch(
      itemAdded({
        slug: 'organic-tee',
        sku: 'ORGANIC-TEE-1',
        quantity: 2,
        maxQuantity: 10,
        price: 1,
      }),
    );
    expect(JSON.parse(memory.get('shop.bag.v1'))).toEqual([
      { slug: 'organic-tee', sku: 'ORGANIC-TEE-1', quantity: 2 },
    ]);
    expect(loadBag(storage)).toEqual([{ slug: 'organic-tee', sku: 'ORGANIC-TEE-1', quantity: 2 }]);
    storage.setItem(
      'shop.bag.v1',
      JSON.stringify([
        { slug: 'ok', sku: 'OK', quantity: 99 },
        { slug: '<b>', sku: 'X', quantity: 1 },
        'junk',
      ]),
    );
    expect(loadBag(storage)).toEqual([]);
    storage.setItem('shop.bag.v1', '{not json');
    expect(loadBag(storage)).toEqual([]);
    // Storage that throws is ignored.
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(loadBag(broken)).toEqual([]);
    expect(() => saveBag([{ slug: 'a', sku: 'A', quantity: 1 }], broken)).not.toThrow();
  });
});
