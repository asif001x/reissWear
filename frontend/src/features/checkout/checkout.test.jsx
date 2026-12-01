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
  signedInAs,
} from '../../test/renderRoute.jsx';
import { cartBody, cartLine, storefrontHandlers } from '../catalog/test/fixtures.js';
import { orderFixture } from '../orders/test/fixtures.js';

const ada = customerUser();
const home = {
  id: 'a1',
  fullName: 'Ada Lovelace',
  phone: '+44 20 7946 0958',
  line1: '12 St James Square',
  line2: null,
  area: null,
  city: 'London',
  state: 'Greater London',
  postalCode: 'SW1Y 4JH',
  country: 'GB',
  isDefault: true,
};
const METHODS = [
  {
    code: 'standard',
    name: 'Standard',
    description: '',
    fee: 500,
    freeOverAmount: null,
    estimatedDaysMin: 3,
    estimatedDaysMax: 5,
  },
  {
    code: 'express',
    name: 'Express',
    description: 'Next day',
    fee: 1500,
    freeOverAmount: null,
    estimatedDaysMin: 1,
    estimatedDaysMax: 1,
  },
];
const items = [cartLine({ id: 'l1', quantity: 2, lineTotal: 7600 })];

/** The quote as the server would calculate it for the request body. */
function quoteFor(body, { lines = items, issues = [] } = {}) {
  const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
  // Delivery options are listed for the address, or for the country before it is complete.
  const methods = body.address || body.country ? METHODS : [];
  const method = methods.find((m) => m.code === body.shippingMethod) ?? null;
  const all = [
    ...issues,
    ...(lines.length ? [] : [{ code: 'cart_empty', message: 'Your cart is empty.' }]),
    ...(body.address ? [] : [{ code: 'address_required', message: 'Add a delivery address.' }]),
    ...(body.address && !method
      ? [{ code: 'shipping_method_required', message: 'Choose a delivery option.' }]
      : []),
  ];
  return apiResponse({
    quote: {
      items: lines,
      itemCount: lines.reduce((s, l) => s + l.quantity, 0),
      address: body.address?.addressId ? home : (body.address ?? null),
      shippingMethods: methods,
      shippingMethod: method,
      totals: {
        currency: 'BDT',
        subtotal,
        discountTotal: 0,
        taxTotal: 0,
        shippingTotal: method ? method.fee : null,
        grandTotal: method ? subtotal + method.fee : null,
      },
      issues: all,
      canPlaceOrder: all.length === 0,
    },
  });
}

function checkoutApi(extra = {}, { addresses = [home], quote = {} } = {}) {
  return mockApi(
    storefrontHandlers({
      'GET /auth/session': () => sessionResponse(ada),
      'GET /cart': () => apiResponse({ cart: cartBody(items) }),
      'GET /account/addresses': () => apiResponse({ addresses }),
      'POST /checkout/quote': ({ data }) => quoteFor(data, quote),
      'GET /orders/ORD-261129-7KX2QZ': () => apiResponse({ order: orderFixture() }),
      ...extra,
    }),
  );
}

const renderCheckout = () => renderRoute('/checkout', { preloadedState: signedInAs(ada) });
const placeButton = () => screen.getByRole('button', { name: /অর্ডার কনফার্ম করুন|অর্ডার হচ্ছে/ });
const areaSelect = () => screen.getByLabelText('Select Area');

/** The simple Bangla form: name, mobile, address, district, upazila/thana. */
async function fillSimpleForm(user, { name = 'Rahim Uddin', phone = '01712345678' } = {}) {
  await user.type(await screen.findByLabelText('আপনার নাম'), name);
  await user.type(screen.getByLabelText('আপনার মোবাইল'), phone);
  await user.type(screen.getByLabelText('আপনার ঠিকানা'), 'House 1, Road 2');
  await user.selectOptions(screen.getByLabelText('Select District'), 'Dhaka');
  await user.selectOptions(screen.getByLabelText('Select Upazila'), 'Gulshan');
}

describe('checkout', () => {
  it('when guest checkout is off, guests are sent to sign in first', async () => {
    mockApi(
      storefrontHandlers({
        'GET /settings/public': () => apiResponse({ checkout: { guestCheckout: false } }),
      }),
    );
    const { router } = renderRoute('/checkout');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(router.state.location.state).toEqual({ from: '/checkout' });
  });

  it('reviews the server-calculated summary for the saved address and default delivery', async () => {
    const api = checkoutApi();
    renderCheckout();
    expect(await screen.findByRole('radio', { name: /Deliver to Ada Lovelace/ })).toBeChecked();
    const summary = screen.getByRole('complementary', { name: 'Order summary' });
    expect(await within(summary).findByText('৳81')).toBeInTheDocument(); // 76 + 5 shipping
    expect(within(summary).getAllByText('৳76')).toHaveLength(2); // line and subtotal
    expect(areaSelect()).toHaveValue('standard');
    await waitFor(() => expect(placeButton()).toBeEnabled());
    // Only choices are sent: no prices or totals.
    expect(callsTo(api, 'POST /checkout/quote').at(-1).data).toEqual({
      address: { addressId: 'a1' },
      shippingMethod: 'standard',
    });
  });

  it('choosing another delivery option re-quotes on the server', async () => {
    const user = userEvent.setup();
    const api = checkoutApi();
    renderCheckout();
    await screen.findByRole('radio', { name: /Deliver to Ada Lovelace/ });
    await user.selectOptions(areaSelect(), 'express');
    const summary = screen.getByRole('complementary', { name: 'Order summary' });
    expect(await within(summary).findByText('৳91')).toBeInTheDocument();
    expect(callsTo(api, 'POST /checkout/quote').at(-1).data.shippingMethod).toBe('express');
  });

  it('the simple form: delivery area first, Bangla errors, then district and upazila', async () => {
    const user = userEvent.setup();
    const api = checkoutApi(
      {
        'POST /orders': () =>
          apiResponse({ order: orderFixture(), replayed: false }, { status: 201 }),
      },
      { addresses: [] },
    );
    renderCheckout();
    // The delivery options are offered before the address is complete (quoted for Bangladesh).
    await waitFor(() => expect(areaSelect()).toHaveValue('standard'));
    expect(callsTo(api, 'POST /checkout/quote')[0].data).toEqual({ country: 'BD' });
    expect(screen.getByLabelText('Select Upazila')).toBeDisabled();

    // Pressing the button with an empty form shows what is missing, and sends nothing.
    await waitFor(() => expect(placeButton()).toBeEnabled());
    await user.click(placeButton());
    expect(await screen.findByText('আপনার নাম লিখুন')).toBeInTheDocument();
    expect(screen.getByText('আপনার মোবাইল নাম্বার লিখুন')).toBeInTheDocument();
    expect(screen.getByText('জেলা বেছে নিন')).toBeInTheDocument();
    expect(callsTo(api, 'POST /orders')).toHaveLength(0);

    await fillSimpleForm(user, { phone: '12345' });
    await user.click(placeButton());
    expect(await screen.findByText(/সঠিক মোবাইল নাম্বার লিখুন/)).toBeInTheDocument();
    await user.clear(screen.getByLabelText('আপনার মোবাইল'));
    await user.type(screen.getByLabelText('আপনার মোবাইল'), '+880 1712-345678');
    await user.selectOptions(areaSelect(), 'express');
    await user.click(screen.getByRole('checkbox', { name: /সেভ করুন/ }));
    await waitFor(() =>
      expect(callsTo(api, 'POST /checkout/quote').at(-1).data.address).toBeDefined(),
    );
    await waitFor(() => expect(placeButton()).toBeEnabled());
    await user.click(placeButton());
    await waitFor(() => expect(callsTo(api, 'POST /orders')).toHaveLength(1));
    expect(callsTo(api, 'POST /orders')[0].data).toMatchObject({
      address: {
        fullName: 'Rahim Uddin',
        phone: '+880 1712-345678',
        line1: 'House 1, Road 2',
        area: 'Gulshan',
        city: 'Dhaka',
        state: 'Dhaka',
        country: 'BD',
      },
      shippingMethod: 'express',
      saveAddress: true,
    });
  });

  it('upazilas follow the district', async () => {
    const user = userEvent.setup();
    checkoutApi({}, { addresses: [] });
    renderCheckout();
    await user.selectOptions(await screen.findByLabelText('Select District'), 'Chattogram');
    const upazila = screen.getByLabelText('Select Upazila');
    expect(within(upazila).getByRole('option', { name: /হাটহাজারী/ })).toBeInTheDocument();
    expect(within(upazila).queryByRole('option', { name: /ধানমন্ডি/ })).not.toBeInTheDocument();
    await user.selectOptions(upazila, 'Hathazari');
    await user.selectOptions(screen.getByLabelText('Select District'), 'Dhaka');
    expect(screen.getByLabelText('Select Upazila')).toHaveValue('');
  });

  it('places the order with an idempotency key and shows the confirmation', async () => {
    const user = userEvent.setup();
    const api = checkoutApi({
      'POST /orders': () =>
        apiResponse({ order: orderFixture(), replayed: false }, { status: 201 }),
    });
    const { router } = renderCheckout();
    await user.type(await screen.findByLabelText('Delivery instructions'), 'Ring twice');
    await waitFor(() => expect(placeButton()).toBeEnabled());
    await user.click(placeButton());
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/checkout/complete/ORD-261129-7KX2QZ'),
    );
    expect(
      await screen.findByRole('heading', { name: 'Your order has been placed' }),
    ).toBeInTheDocument();
    expect(screen.getByText('ORD-261129-7KX2QZ')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View order details' })).toHaveAttribute(
      'href',
      '/account/orders/ORD-261129-7KX2QZ',
    );
    const [request] = callsTo(api, 'POST /orders');
    expect(request.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(request.data).toEqual({
      address: { addressId: 'a1' },
      shippingMethod: 'standard',
      expectedTotal: 8100,
      paymentMethod: 'cod',
      deliveryInstructions: 'Ring twice',
    });
  });

  it('a retry after a failure reuses the key; repeated clicks send one request', async () => {
    const user = userEvent.setup();
    let attempt = 0;
    let release;
    const api = checkoutApi({
      'POST /orders': async () => {
        attempt += 1;
        if (attempt === 1) return apiError(503, 'NOT_READY', 'Service unavailable');
        await new Promise((resolve) => {
          release = resolve;
        });
        return apiResponse({ order: orderFixture(), replayed: true });
      },
    });
    renderCheckout();
    await waitFor(() => expect(placeButton()).toBeEnabled());
    await user.click(placeButton());
    expect(await screen.findByText('Your order was not placed')).toBeInTheDocument();
    expect(screen.getByText(/placed at most once/)).toBeInTheDocument();

    await user.click(placeButton());
    expect(await screen.findByRole('button', { name: 'অর্ডার হচ্ছে…' })).toBeDisabled();
    await user.click(placeButton());
    expect(callsTo(api, 'POST /orders')).toHaveLength(2);
    const [first, second] = callsTo(api, 'POST /orders');
    expect(second.headers['Idempotency-Key']).toBe(first.headers['Idempotency-Key']);
    release();
    expect(
      await screen.findByRole('heading', { name: 'Your order has been placed' }),
    ).toBeInTheDocument();
  });

  it('explains stock and price refusals and does not claim success', async () => {
    const user = userEvent.setup();
    let response = apiError(
      409,
      'INSUFFICIENT_STOCK',
      'Some items do not have enough stock. Review your cart.',
    );
    checkoutApi({ 'POST /orders': () => response });
    const { router } = renderCheckout();
    await waitFor(() => expect(placeButton()).toBeEnabled());
    await user.click(placeButton());
    expect(await screen.findByText('Your bag needs attention')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review your bag' })).toHaveAttribute('href', '/cart');
    expect(router.state.location.pathname).toBe('/checkout');

    response = apiError(409, 'PRICE_CHANGED', 'The order total has changed.', [
      { path: 'body.expectedTotal', message: 'The total has changed', grandTotal: 9100 },
    ]);
    await waitFor(() => expect(placeButton()).toBeEnabled());
    await user.click(placeButton());
    expect(await screen.findByText('The total has changed')).toBeInTheDocument();
    expect(screen.getByText(/The new total is ৳91/)).toBeInTheDocument();
  });

  it('explains the order limit with when the next order can be placed', async () => {
    const user = userEvent.setup();
    const message =
      'You have reached the limit of 2 orders in 24 hours from this browser. You can order again in about 5 hours. If you need help, please contact us.';
    checkoutApi({
      'POST /orders': () =>
        apiError(429, 'ORDER_LIMIT_REACHED', message, [
          {
            path: 'order',
            basis: 'device',
            retryAt: '2026-12-01T09:30:00.000Z',
            maxOrders: 2,
            windowHours: 24,
          },
        ]),
    });
    const { router } = renderCheckout();
    await waitFor(() => expect(placeButton()).toBeEnabled());
    await user.click(placeButton());
    expect(await screen.findByText('Order limit reached')).toBeInTheDocument();
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.getByText(/You can place your next order after/)).toHaveTextContent(/1 Dec 2026/);
    expect(router.state.location.pathname).toBe('/checkout');
  });

  it('shows line problems from the quote and blocks the order; an empty cart has its own state', async () => {
    const problem = {
      code: 'insufficient_stock',
      message: 'Only 1 left: lower the quantity to continue.',
      sku: 'ORGANIC-TEE-1',
    };
    const first = checkoutApi({}, { quote: { issues: [problem] } });
    const view = renderCheckout();
    expect(await screen.findByText(/Only 1 left/)).toBeInTheDocument();
    await waitFor(() => expect(callsTo(first, 'POST /checkout/quote').length).toBeGreaterThan(1));
    expect(placeButton()).toBeDisabled();
    view.unmount();
    first.mockRestore();

    checkoutApi({}, { quote: { lines: [] } });
    renderCheckout();
    expect(await screen.findByText('Your bag is empty')).toBeInTheDocument();
  });

  it('shows an error with retry when the quote fails', async () => {
    const user = userEvent.setup();
    let fail = true;
    checkoutApi({
      'POST /checkout/quote': ({ data }) =>
        fail ? apiError(500, 'INTERNAL_ERROR', 'Something went wrong') : quoteFor(data),
    });
    renderCheckout();
    expect(await screen.findByText("We couldn't prepare checkout")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: /try again/i }));
    await waitFor(() => expect(placeButton()).toBeEnabled());
  });
});

describe('guest checkout (no account)', () => {
  const bag = [{ slug: 'organic-tee', sku: 'ORGANIC-TEE-1', quantity: 2 }];
  const renderGuest = (preloaded = {}) =>
    renderRoute('/checkout', {
      preloadedState: { cart: { lines: bag, isOpen: false }, ...preloaded },
    });
  const GUEST_KEY = 'k'.repeat(43);

  function guestApi(extra = {}) {
    return mockApi(
      storefrontHandlers({
        'GET /settings/public': () => apiResponse({ checkout: { guestCheckout: true } }),
        'POST /checkout/guest/quote': ({ data }) => quoteFor(data),
        ...extra,
      }),
    );
  }

  const fillAddress = (user) => fillSimpleForm(user, { phone: '+8801712345678' });

  it('orders without an account: bag lines, new address, optional email; opens the order', async () => {
    const user = userEvent.setup();
    localStorage.clear();
    const api = guestApi({
      'POST /orders/guest': () =>
        apiResponse(
          { order: orderFixture(), replayed: false, guestKey: GUEST_KEY },
          { status: 201 },
        ),
      'GET /orders/guest/ORD-261129-7KX2QZ': () => apiResponse({ order: orderFixture() }),
    });
    const { router, store } = renderGuest();
    expect(await screen.findByText(/No account needed/)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /সেভ করুন/ })).not.toBeInTheDocument();
    await fillAddress(user);
    await user.type(screen.getByLabelText('ইমেইল (ঐচ্ছিক)'), 'rahim@example.com');
    await waitFor(() => expect(placeButton()).toBeEnabled());
    await user.click(placeButton());

    // Placing the order is several async steps (quote, submit, store the key, navigate): allow
    // more than waitFor's 1 s default so a busy machine or CI does not fail the test.
    await waitFor(
      () => expect(router.state.location.pathname).toBe('/orders/track/ORD-261129-7KX2QZ'),
      { timeout: 5000 },
    );
    const [request] = callsTo(api, 'POST /orders/guest');
    expect(request.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(request.data).toEqual({
      items: bag,
      address: expect.objectContaining({
        fullName: 'Rahim Uddin',
        area: 'Gulshan',
        city: 'Dhaka',
        country: 'BD',
      }),
      email: 'rahim@example.com',
      shippingMethod: 'standard',
      expectedTotal: 8100,
      paymentMethod: 'cod',
    });
    // The quote sent the bag lines too, never a price.
    expect(callsTo(api, 'POST /checkout/guest/quote').at(-1).data.items).toEqual(bag);

    expect(await screen.findByText('Your order has been placed')).toBeInTheDocument();
    expect(screen.getByText(/Keep this link/)).toBeInTheDocument();
    // The key is kept in this browser and sent as a header, and removed from the address bar.
    expect(JSON.parse(localStorage.getItem('shop.guestOrders'))).toEqual({
      'ORD-261129-7KX2QZ': GUEST_KEY,
    });
    const [view] = callsTo(api, 'GET /orders/guest/ORD-261129-7KX2QZ');
    expect(view.headers['X-Order-Key']).toBe(GUEST_KEY);
    await waitFor(() => expect(router.state.location.hash).toBe(''));
    // The bag was emptied.
    expect(store.getState().cart.lines).toEqual([]);
  });

  it('an invalid email blocks the order', async () => {
    const user = userEvent.setup();
    const api = guestApi();
    renderGuest();
    await fillAddress(user);
    await user.type(screen.getByLabelText('ইমেইল (ঐচ্ছিক)'), 'not-an-email');
    await waitFor(() => expect(placeButton()).toBeEnabled());
    await user.click(placeButton());
    expect(
      await screen.findByText(
        'Enter a valid email address, or leave it empty',
        {},
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();
    expect(callsTo(api, 'POST /orders/guest')).toHaveLength(0);
  });

  it('a staff session checks out as a guest, with a note', async () => {
    guestApi({
      'GET /auth/session': () =>
        sessionResponse({
          id: 'u1',
          email: 's@example.com',
          accountType: 'staff',
          role: 'admin',
          permissions: [],
        }),
    });
    renderGuest({
      auth: {
        status: 'authenticated',
        user: {
          id: 'u1',
          email: 's@example.com',
          accountType: 'staff',
          role: 'admin',
          permissions: [],
        },
      },
    });
    expect(
      await screen.findByText(/signed in with a staff account: this order is placed as a guest/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Access denied/)).not.toBeInTheDocument();
    expect(await screen.findByLabelText('আপনার নাম')).toBeInTheDocument();
  });

  it('an empty bag shows the empty state and quotes nothing', async () => {
    const api = guestApi();
    renderRoute('/checkout');
    expect(await screen.findByText('Your bag is empty')).toBeInTheDocument();
    expect(callsTo(api, 'POST /checkout/guest/quote')).toHaveLength(0);
  });
});

describe('guest orders: find and open', () => {
  const GUEST_KEY = 'g'.repeat(43);

  it('finds an order by number and phone, then opens it with the new key', async () => {
    const user = userEvent.setup();
    localStorage.clear();
    const api = mockApi(
      storefrontHandlers({
        'POST /orders/guest/lookup': () =>
          apiResponse({ order: orderFixture(), guestKey: GUEST_KEY }),
        'GET /orders/guest/ORD-261129-7KX2QZ': () => apiResponse({ order: orderFixture() }),
      }),
    );
    const { router } = renderRoute('/orders/track');
    await user.type(await screen.findByLabelText('Order number'), 'ORD-261129-7KX2QZ');
    await user.type(screen.getByLabelText('Phone number'), '01712345678');
    await user.click(screen.getByRole('button', { name: 'Find order' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/orders/track/ORD-261129-7KX2QZ'),
    );
    expect(callsTo(api, 'POST /orders/guest/lookup')[0].data).toEqual({
      orderNumber: 'ORD-261129-7KX2QZ',
      phone: '01712345678',
    });
    expect(
      await screen.findByRole('heading', { name: 'Order ORD-261129-7KX2QZ' }),
    ).toBeInTheDocument();
    expect(callsTo(api, 'GET /orders/guest/ORD-261129-7KX2QZ')[0].headers['X-Order-Key']).toBe(
      GUEST_KEY,
    );
  });

  it('a wrong number or phone says so', async () => {
    const user = userEvent.setup();
    mockApi(
      storefrontHandlers({
        'POST /orders/guest/lookup': () => apiError(404, 'ORDER_NOT_FOUND', 'Order not found'),
      }),
    );
    renderRoute('/orders/track');
    await user.type(await screen.findByLabelText('Order number'), 'ORD-261129-7KX2QZ');
    await user.type(screen.getByLabelText('Phone number'), '01799999999');
    await user.click(screen.getByRole('button', { name: 'Find order' }));
    expect(
      await screen.findByText(/could not find an order with this number and phone number/),
    ).toBeInTheDocument();
  });

  it('an account order found by number + phone shows its status only', async () => {
    const user = userEvent.setup();
    const api = mockApi(
      storefrontHandlers({
        'POST /orders/guest/lookup': () =>
          apiResponse({
            access: 'status',
            tracking: {
              orderNumber: 'ORD-261130-9H5H6Z',
              placedAt: '2026-11-30T08:00:00.000Z',
              status: 'shipped',
              statusHistory: [
                { status: 'pending', at: '2026-11-30T08:00:00.000Z' },
                { status: 'confirmed', at: '2026-11-30T09:00:00.000Z' },
                { status: 'shipped', at: '2026-11-30T12:00:00.000Z' },
              ],
              itemCount: 3,
              grandTotal: 830000,
              currency: 'BDT',
              paymentStatus: 'unpaid',
            },
          }),
      }),
    );
    const { router } = renderRoute('/orders/track');
    await user.type(await screen.findByLabelText('Order number'), 'ORD-261130-9H5H6Z');
    await user.type(screen.getByLabelText('Phone number'), '01709024403');
    await user.click(screen.getByRole('button', { name: 'Find order' }));

    const view = (await screen.findByRole('heading', { level: 2, name: 'Shipped' })).closest(
      'section',
    );
    expect(view).toHaveTextContent('ORD-261130-9H5H6Z');
    const steps = within(view).getByRole('list', { name: 'Order progress' });
    expect(
      within(steps)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      expect.stringMatching(/^Placed/),
      expect.stringMatching(/^Confirmed/),
      'Being prepared',
      expect.stringMatching(/^Shipped/),
      'Delivered',
    ]);
    expect(within(steps).getByText('Shipped').closest('li')).toHaveAttribute(
      'aria-current',
      'step',
    );
    expect(view).toHaveTextContent('3');
    expect(view).toHaveTextContent(/৳8,300/);
    expect(view).toHaveTextContent('Unpaid');
    // No actions here; the full order needs the account.
    expect(within(view).queryByRole('button', { name: /cancel|pay/i })).not.toBeInTheDocument();
    expect(
      within(view).getByRole('link', { name: 'Sign in to see the full order' }),
    ).toHaveAttribute('href', '/login');
    expect(router.state.location.pathname).toBe('/orders/track');
    expect(callsTo(api, 'POST /orders/guest/lookup')).toHaveLength(1);

    await user.click(within(view).getByRole('button', { name: 'Track another order' }));
    expect(screen.getByLabelText('Order number')).toHaveValue('');
  });

  it('a signed-in customer finds their own order by number: it opens in the account', async () => {
    const user = userEvent.setup();
    const api = mockApi(
      storefrontHandlers({
        'GET /auth/session': () => sessionResponse(ada),
        'GET /orders/ORD-261130-9H5H6Z': () =>
          apiResponse({ order: orderFixture({ orderNumber: 'ORD-261130-9H5H6Z' }) }),
      }),
    );
    const { router } = renderRoute('/orders/track', { preloadedState: signedInAs(ada) });
    await user.type(await screen.findByLabelText('Order number'), 'ORD-261130-9H5H6Z');
    await user.type(screen.getByLabelText('Phone number'), '01709024403');
    await user.click(screen.getByRole('button', { name: 'Find order' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/account/orders/ORD-261130-9H5H6Z'),
    );
    // The guest lookup (number + phone) is not used for the customer's own order.
    expect(callsTo(api, 'POST /orders/guest/lookup')).toHaveLength(0);
  });

  it('a signed-in customer with another order number gets the not-found message', async () => {
    const user = userEvent.setup();
    mockApi(
      storefrontHandlers({
        'GET /auth/session': () => sessionResponse(ada),
        'GET /orders/ORD-261129-7KX2QZ': () => apiError(404, 'ORDER_NOT_FOUND', 'Order not found'),
        'POST /orders/guest/lookup': () => apiError(404, 'ORDER_NOT_FOUND', 'Order not found'),
      }),
    );
    renderRoute('/orders/track', { preloadedState: signedInAs(ada) });
    await user.type(await screen.findByLabelText('Order number'), 'ORD-261129-7KX2QZ');
    await user.type(screen.getByLabelText('Phone number'), '01799999999');
    await user.click(screen.getByRole('button', { name: 'Find order' }));
    expect(
      await screen.findByText(/could not find an order with this number and phone number/),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See your orders' })).toHaveAttribute(
      'href',
      '/account/orders',
    );
  });

  it('a private link with a wrong key offers the lookup form; without a key too', async () => {
    localStorage.clear();
    mockApi(
      storefrontHandlers({
        'GET /orders/guest/ORD-261129-7KX2QZ': () =>
          apiError(404, 'ORDER_NOT_FOUND', 'Order not found'),
      }),
    );
    renderRoute(`/orders/track/ORD-261129-7KX2QZ#key=${'z'.repeat(43)}`);
    expect(await screen.findByText('This order link does not work')).toBeInTheDocument();
    expect(screen.getByLabelText('Order number')).toHaveValue('ORD-261129-7KX2QZ');
  });

  it('opens a saved order; a guest can submit a bKash payment with the key', async () => {
    const user = userEvent.setup();
    localStorage.setItem('shop.guestOrders', JSON.stringify({ 'ORD-261129-7KX2QZ': GUEST_KEY }));
    const manual = orderFixture({
      paymentMethod: 'bkash',
      paymentKind: 'manual',
      paymentMethodName: 'bKash',
      payment: {
        kind: 'manual',
        method: {
          code: 'bkash',
          kind: 'manual',
          displayName: 'bKash',
          accountNumber: '01700-000000',
          accountName: '',
          accountType: 'merchant',
          instructions: '',
          requireTransactionId: true,
          requireSenderPhone: false,
          screenshotPolicy: 'none',
        },
        amountDue: 8100,
        currency: 'BDT',
        canSubmit: true,
        submissions: [],
      },
    });
    const api = mockApi(
      storefrontHandlers({
        'GET /orders/guest/ORD-261129-7KX2QZ': () => apiResponse({ order: manual }),
        'POST /orders/guest/ORD-261129-7KX2QZ/payments': () =>
          apiResponse({ submission: { id: 's1' } }, { status: 201 }),
      }),
    );
    renderRoute('/orders/track/ORD-261129-7KX2QZ');
    await user.type(await screen.findByLabelText(/Transaction ID/), '8N7A6B5C9D');
    await user.click(screen.getByRole('button', { name: /Submit/ }));
    await waitFor(() =>
      expect(callsTo(api, 'POST /orders/guest/ORD-261129-7KX2QZ/payments')).toHaveLength(1),
    );
    expect(
      callsTo(api, 'POST /orders/guest/ORD-261129-7KX2QZ/payments')[0].headers['X-Order-Key'],
    ).toBe(GUEST_KEY);
  });
});
