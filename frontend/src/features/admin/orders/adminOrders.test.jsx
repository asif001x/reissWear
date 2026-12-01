import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import {
  apiError,
  apiResponse,
  callsTo,
  mockApi,
  renderRoute,
} from '../../../test/renderRoute.jsx';
import { adminOrderFixture, adminOrderSummaryFixture } from '../../orders/test/fixtures.js';
import {
  apiPage,
  pageMeta,
  sessionAs,
  signedInStaff,
  staffUser,
  staffWith,
} from '../test/fixtures.js';

const ID = 'o0000000000000000000000a';

function adminApi(user, extra = {}) {
  return mockApi({ ...sessionAs(user), ...extra });
}
const render = (path, user) => renderRoute(path, { preloadedState: signedInStaff(user) });

describe('admin order list', () => {
  it('lists orders and keeps search, filters and page in the URL', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = adminApi(admin, {
      'GET /admin/orders': () => apiPage([adminOrderSummaryFixture()], pageMeta(1)),
    });
    const { router } = render('/admin/orders', admin);
    const link = await screen.findByRole('link', { name: 'ORD-261129-7KX2QZ' });
    expect(link).toHaveAttribute('href', `/admin/orders/${ID}`);
    const row = link.closest('tr');
    expect(within(row).getByText('ada@example.com')).toBeInTheDocument();
    expect(within(row).getByText('Pending')).toBeInTheDocument();
    expect(within(row).getByText('Unpaid')).toBeInTheDocument();
    expect(within(row).getByText('৳81')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Status'), 'shipped');
    await waitFor(() => expect(router.state.location.search).toBe('?status=shipped'));
    await user.type(screen.getByLabelText('Search orders'), 'ord-2611');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(router.state.location.search).toBe('?status=shipped&q=ord-2611'));
    await user.selectOptions(screen.getByLabelText('Payment'), 'paid');
    await user.selectOptions(screen.getByLabelText('Sort by'), 'grandTotal');
    await waitFor(() =>
      expect(callsTo(api, 'GET /admin/orders').at(-1).params).toEqual({
        page: 1,
        limit: 20,
        q: 'ord-2611',
        status: 'shipped',
        paymentStatus: 'paid',
        sort: 'grandTotal',
      }),
    );
  });

  it('empty, filtered-empty and error states', async () => {
    const admin = staffUser();
    let response = apiPage([], pageMeta(0));
    adminApi(admin, { 'GET /admin/orders': () => response });
    const first = render('/admin/orders', admin);
    expect(await screen.findByText('No orders yet')).toBeInTheDocument();
    first.unmount();
    const second = render('/admin/orders?status=delivered', admin);
    expect(await screen.findByText('No orders match these filters')).toBeInTheDocument();
    second.unmount();
    response = apiError(500, 'INTERNAL_ERROR', 'Something went wrong');
    render('/admin/orders', admin);
    expect(await screen.findByText('Could not load orders')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });

  it('staff without order:read get the access state and no request', async () => {
    const user = staffWith([P.PRODUCT_READ]);
    const api = adminApi(user);
    render('/admin/orders', user);
    expect(await screen.findByText(/does not include access/)).toBeInTheDocument();
    expect(callsTo(api, 'GET /admin/orders')).toHaveLength(0);
  });
});

describe('admin order detail', () => {
  it('shows the full order and offers only the allowed next steps', async () => {
    const admin = staffUser();
    adminApi(admin, {
      [`GET /admin/orders/${ID}`]: () => apiResponse({ order: adminOrderFixture() }),
    });
    render(`/admin/orders/${ID}`, admin);
    expect(
      await screen.findByRole('heading', { name: 'Order ORD-261129-7KX2QZ' }),
    ).toBeInTheDocument();
    expect(screen.getByText('ada@example.com')).toBeInTheDocument();
    expect(screen.getByText('Customer note: Ring twice')).toBeInTheDocument();
    expect(screen.getByText('ORGANIC-TEE-1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm order' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel order' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark as shipped' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record payment' })).not.toBeInTheDocument();
  });

  it('changes the status after confirmation; the API result is shown', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    let order = adminOrderFixture();
    const api = adminApi(admin, {
      [`GET /admin/orders/${ID}`]: () => apiResponse({ order }),
      [`POST /admin/orders/${ID}/status`]: ({ data }) => {
        order = adminOrderFixture({
          status: data.status,
          actions: { transitions: ['processing'], canCancel: true, canRecordPayment: false },
        });
        return apiResponse({ order });
      },
    });
    render(`/admin/orders/${ID}`, admin);
    await user.click(await screen.findByRole('button', { name: 'Confirm order' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Confirm order?' });
    await user.type(
      within(dialog).getByLabelText('Note for the team (optional)'),
      'Called the customer',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Confirm order' }));
    expect(await screen.findByRole('button', { name: 'Start processing' })).toBeInTheDocument();
    expect(callsTo(api, `POST /admin/orders/${ID}/status`)[0].data).toEqual({
      status: 'confirmed',
      note: 'Called the customer',
    });
  });

  it('cancelling needs a reason; a conflict from the API is shown in the dialog', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = adminApi(admin, {
      [`GET /admin/orders/${ID}`]: () => apiResponse({ order: adminOrderFixture() }),
      [`POST /admin/orders/${ID}/cancel`]: () =>
        apiError(409, 'ORDER_STATE_CONFLICT', 'This order was changed by someone else.'),
    });
    render(`/admin/orders/${ID}`, admin);
    await user.click(await screen.findByRole('button', { name: 'Cancel order' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Cancel ORD-261129-7KX2QZ?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel order' }));
    expect(within(dialog).getByText('Give a reason (at least 3 characters).')).toBeInTheDocument();
    expect(callsTo(api, `POST /admin/orders/${ID}/cancel`)).toHaveLength(0);
    await user.type(
      within(dialog).getByLabelText('Reason (required, staff only)'),
      'Customer asked',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Cancel order' }));
    expect(
      await within(dialog).findByText('This order was changed by someone else.'),
    ).toBeInTheDocument();
    expect(callsTo(api, `POST /admin/orders/${ID}/cancel`)[0].data).toEqual({
      reason: 'Customer asked',
    });
  });

  it('records a COD payment and adds internal notes', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    let order = adminOrderFixture({
      status: 'delivered',
      actions: { transitions: [], canCancel: false, canRecordPayment: true },
    });
    const api = adminApi(admin, {
      [`GET /admin/orders/${ID}`]: () => apiResponse({ order }),
      [`POST /admin/orders/${ID}/payment`]: () => {
        order = {
          ...order,
          paymentStatus: 'paid',
          actions: { ...order.actions, canRecordPayment: false },
        };
        return apiResponse({ order });
      },
      [`POST /admin/orders/${ID}/notes`]: ({ data }) => {
        order = {
          ...order,
          internalNotes: [
            {
              id: 'n1',
              body: data.body,
              author: { name: 'Grace Hopper' },
              at: '2026-11-30T10:00:00.000Z',
            },
          ],
        };
        return apiResponse({ order }, { status: 201 });
      },
    });
    render(`/admin/orders/${ID}`, admin);
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Record payment' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Record payment' }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Record payment' })).not.toBeInTheDocument(),
    );
    expect(callsTo(api, `POST /admin/orders/${ID}/payment`)[0].data).toEqual({ status: 'paid' });

    await user.type(screen.getByLabelText('Add a note'), 'Courier confirmed cash');
    await user.click(screen.getByRole('button', { name: 'Add note' }));
    expect(await screen.findByText('Courier confirmed cash')).toBeInTheDocument();
  });

  it('support can read and add notes, but sees no status, payment or cancel actions', async () => {
    const support = staffWith([P.ORDER_READ, P.ORDER_NOTE]);
    adminApi(support, {
      [`GET /admin/orders/${ID}`]: () => apiResponse({ order: adminOrderFixture() }),
    });
    render(`/admin/orders/${ID}`, support);
    expect(
      await screen.findByRole('heading', { name: 'Order ORD-261129-7KX2QZ' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm order' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Add a note')).toBeInTheDocument();
  });

  it('a missing order shows the not-found state', async () => {
    const admin = staffUser();
    adminApi(admin, {
      [`GET /admin/orders/${ID}`]: () => apiError(404, 'ORDER_NOT_FOUND', 'Order not found'),
    });
    render(`/admin/orders/${ID}`, admin);
    expect(await screen.findByText('Order not found')).toBeInTheDocument();
  });
});

describe('shipping methods', () => {
  const method = {
    id: 's1',
    code: 'standard',
    name: 'Standard',
    description: '',
    fee: 500,
    freeOverAmount: 5000,
    countries: [],
    estimatedDaysMin: 3,
    estimatedDaysMax: 5,
    status: 'active',
    sortOrder: 0,
  };

  it('lists methods and creates one, sending amounts as minor units', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    let methods = [method];
    const api = adminApi(admin, {
      'GET /admin/shipping-methods': () => apiResponse({ methods }),
      'POST /admin/shipping-methods': ({ data }) => {
        methods = [...methods, { ...method, ...data, id: 's2' }];
        return apiResponse({ method: methods.at(-1) }, { status: 201 });
      },
    });
    render('/admin/shipping', admin);
    const row = (await screen.findByText('Standard')).closest('tr');
    expect(within(row).getByText('Free from ৳50')).toBeInTheDocument();
    expect(within(row).getByText('3–5 working days')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'New method' }));
    const dialog = screen.getByRole('dialog', { name: 'New shipping method' });
    await user.type(within(dialog).getByLabelText('Name'), 'Express');
    await user.type(within(dialog).getByLabelText('Code'), 'express');
    await user.type(within(dialog).getByLabelText('Fee (৳)'), '14.99');
    await user.type(within(dialog).getByLabelText('Countries (optional)'), 'us, ca');
    await user.click(within(dialog).getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('Express')).toBeInTheDocument();
    expect(callsTo(api, 'POST /admin/shipping-methods')[0].data).toMatchObject({
      code: 'express',
      name: 'Express',
      fee: 1499,
      freeOverAmount: null,
      countries: ['US', 'CA'],
    });
  });

  it('order managers can read but not change methods', async () => {
    const manager = staffWith([P.SHIPPING_READ, P.ORDER_READ]);
    adminApi(manager, { 'GET /admin/shipping-methods': () => apiResponse({ methods: [method] }) });
    render('/admin/shipping', manager);
    expect(await screen.findByText('Standard')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New method' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Standard' })).not.toBeInTheDocument();
  });
});
