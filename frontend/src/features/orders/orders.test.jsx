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
import { cartBody, storefrontHandlers } from '../catalog/test/fixtures.js';
import { orderFixture, orderSummaryFixture } from './test/fixtures.js';

const ada = customerUser();
const NUMBER = 'ORD-261129-7KX2QZ';
const page = (items, { page: p = 1, total = items.length, limit = 10 } = {}) => ({
  status: 200,
  headers: {},
  data: {
    success: true,
    data: items,
    meta: {
      page: p,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      hasNextPage: p * limit < total,
    },
  },
});

function ordersApi(extra = {}) {
  return mockApi(
    storefrontHandlers({
      'GET /auth/session': () => sessionResponse(ada),
      'GET /cart': () => apiResponse({ cart: cartBody([]) }),
      ...extra,
    }),
  );
}
const renderAs = (path) => renderRoute(path, { preloadedState: signedInAs(ada) });

describe('order history', () => {
  it('lists the customer’s orders with status, date and total, and paginates in the URL', async () => {
    const api = ordersApi({
      'GET /orders': ({ params }) =>
        page([orderSummaryFixture({ status: params.page === 2 ? 'delivered' : 'pending' })], {
          page: params.page,
          total: 11,
        }),
    });
    renderAs('/account/orders');
    const link = await screen.findByRole('link', { name: new RegExp(NUMBER) });
    expect(link).toHaveAttribute('href', `/account/orders/${NUMBER}`);
    expect(within(link).getByText('Placed')).toBeInTheDocument();
    expect(within(link).getByText('৳81')).toBeInTheDocument();
    expect(within(link).getByText(/29 Nov 2026 · 2 items/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Orders' })).toHaveAttribute('aria-current', 'page');
    const user = userEvent.setup();
    await user.click(screen.getByRole('link', { name: /Next/ }));
    expect(await screen.findByText('Delivered')).toBeInTheDocument();
    expect(callsTo(api, 'GET /orders').at(-1).params).toEqual({ page: 2, limit: 10 });
  });

  it('empty, loading and error states', async () => {
    const user = userEvent.setup();
    let fail = true;
    ordersApi({
      'GET /orders': async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
        return fail ? apiError(500, 'INTERNAL_ERROR', 'Something went wrong') : page([]);
      },
    });
    renderAs('/account/orders');
    expect(await screen.findByRole('status', { name: 'Loading your orders' })).toBeInTheDocument();
    expect(await screen.findByText("We couldn't load your orders")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('No orders yet')).toBeInTheDocument();
  });
});

describe('order detail', () => {
  it('shows the snapshot: items, delivery, totals and status history', async () => {
    ordersApi({
      [`GET /orders/${NUMBER}`]: () =>
        apiResponse({
          order: orderFixture({
            status: 'shipped',
            canCancel: false,
            deliveryInstructions: 'Leave with the porter',
            statusHistory: [
              { from: null, to: 'pending', by: 'customer', at: '2026-11-29T10:00:00.000Z' },
              { from: 'pending', to: 'confirmed', by: 'staff', at: '2026-11-29T11:00:00.000Z' },
              { from: 'processing', to: 'shipped', by: 'staff', at: '2026-11-30T09:00:00.000Z' },
            ],
          }),
        }),
    });
    renderAs(`/account/orders/${NUMBER}`);
    expect(await screen.findByRole('heading', { name: `Order ${NUMBER}` })).toBeInTheDocument();
    const history = screen.getByRole('region', { name: 'Status' });
    expect(
      within(history)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      expect.stringMatching(/^Placed .* You$/),
      expect.stringMatching(/^Confirmed .* The store$/),
      expect.stringMatching(/^Shipped .* The store$/),
    ]);
    expect(screen.getByText('Organic Tee')).toBeInTheDocument();
    expect(screen.getByText('2 × ৳38')).toBeInTheDocument();
    expect(screen.getByText('Instructions: Leave with the porter')).toBeInTheDocument();
    expect(screen.getByText('Cash on delivery · Unpaid')).toBeInTheDocument();
    expect(screen.getByText('৳81')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
  });

  it('a historical order placed in USD is shown in USD, never as taka', async () => {
    const usd = orderFixture();
    usd.totals = { ...usd.totals, currency: 'USD' };
    ordersApi({ [`GET /orders/${NUMBER}`]: () => apiResponse({ order: usd }) });
    renderAs(`/account/orders/${NUMBER}`);
    expect(await screen.findByRole('heading', { name: `Order ${NUMBER}` })).toBeInTheDocument();
    expect(screen.getByText(/^USD\s81$/)).toBeInTheDocument();
    expect(screen.getByText(/^2 × USD\s38$/)).toBeInTheDocument();
    expect(screen.queryByText(/৳/)).not.toBeInTheDocument();
  });

  it('shows the courier, tracking code and courier updates once the parcel exists', async () => {
    ordersApi({
      [`GET /orders/${NUMBER}`]: () =>
        apiResponse({
          order: orderFixture({
            status: 'shipped',
            courier: {
              name: 'Steadfast',
              trackingCode: 'TRK900001',
              trackingUrl: 'https://track.example/t/TRK900001',
              status: 'pending',
              statusAt: '2026-11-30T12:00:00.000Z',
              history: [
                { status: 'in_review', at: '2026-11-30T10:00:00.000Z' },
                { status: 'pending', at: '2026-11-30T12:00:00.000Z' },
              ],
            },
          }),
        }),
    });
    renderAs(`/account/orders/${NUMBER}`);
    const section = (await screen.findByRole('heading', { name: 'Delivery by Steadfast' })).closest(
      'section',
    );
    expect(within(section).getByRole('link', { name: 'TRK900001' })).toHaveAttribute(
      'href',
      'https://track.example/t/TRK900001',
    );
    const updates = within(section).getByRole('list', { name: 'Courier updates' });
    expect(
      within(updates)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([expect.stringContaining('Pending'), expect.stringContaining('In review')]);
  });

  it('shows no courier section before the parcel exists', async () => {
    ordersApi({ [`GET /orders/${NUMBER}`]: () => apiResponse({ order: orderFixture() }) });
    renderAs(`/account/orders/${NUMBER}`);
    await screen.findByRole('heading', { name: `Order ${NUMBER}` });
    expect(screen.queryByText(/Delivery by/)).not.toBeInTheDocument();
  });

  it('cancels an eligible order after confirmation and shows the result from the API', async () => {
    const user = userEvent.setup();
    let order = orderFixture();
    const api = ordersApi({
      [`GET /orders/${NUMBER}`]: () => apiResponse({ order }),
      [`POST /orders/${NUMBER}/cancel`]: () => {
        order = orderFixture({
          status: 'cancelled',
          paymentStatus: 'voided',
          canCancel: false,
          cancellation: {
            by: 'customer',
            reason: 'Changed my mind',
            at: '2026-11-29T12:00:00.000Z',
          },
        });
        return apiResponse({ order });
      },
    });
    renderAs(`/account/orders/${NUMBER}`);
    await user.click(await screen.findByRole('button', { name: 'Cancel order' }));
    const dialog = screen.getByRole('alertdialog', { name: `Cancel order ${NUMBER}?` });
    await user.type(within(dialog).getByLabelText('Reason (optional)'), 'Changed my mind');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel order' }));
    expect(await screen.findByText('This order was cancelled')).toBeInTheDocument();
    expect(screen.getByText(/Reason: Changed my mind/)).toBeInTheDocument();
    expect(callsTo(api, `POST /orders/${NUMBER}/cancel`)[0].data).toEqual({
      reason: 'Changed my mind',
    });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument(),
    );
  });

  it('a refused cancellation keeps the dialog open with the reason', async () => {
    const user = userEvent.setup();
    ordersApi({
      [`GET /orders/${NUMBER}`]: () => apiResponse({ order: orderFixture() }),
      [`POST /orders/${NUMBER}/cancel`]: () =>
        apiError(409, 'ORDER_NOT_CANCELLABLE', 'This order can no longer be cancelled online.'),
    });
    renderAs(`/account/orders/${NUMBER}`);
    await user.click(await screen.findByRole('button', { name: 'Cancel order' }));
    const dialog = screen.getByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel order' }));
    expect(
      await within(dialog).findByText('This order can no longer be cancelled online.'),
    ).toBeInTheDocument();
  });

  it('another customer’s or a missing order is "not found"', async () => {
    ordersApi({
      [`GET /orders/${NUMBER}`]: () => apiError(404, 'ORDER_NOT_FOUND', 'Order not found'),
    });
    renderAs(`/account/orders/${NUMBER}`);
    expect((await screen.findAllByText('Order not found')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument();
  });
});
