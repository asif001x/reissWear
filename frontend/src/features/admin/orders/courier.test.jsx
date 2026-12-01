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

// Steadfast on the admin order page, the order list (bulk) and the settings page, against
// mocked API answers shaped like the backend's (orders.dto.js / courier.view.js).

const ID = 'o0000000000000000000000a';
const render = (path, user) => renderRoute(path, { preloadedState: signedInStaff(user) });

const actions = (extra = {}) => ({
  enabled: true,
  configured: true,
  codAmount: 8100,
  problems: [],
  canSend: true,
  canReconcile: false,
  canRefresh: false,
  refreshAvailableAt: null,
  ...extra,
});

const sentCourier = (extra = {}) => ({
  provider: 'steadfast',
  submissionStatus: 'submitted',
  consignmentId: '900001',
  trackingCode: 'TRK900001',
  trackingUrl: null,
  codAmount: 8100,
  attemptedAt: '2026-11-30T10:00:00.000Z',
  attemptedBy: { id: 's1', name: 'Sam Staff', email: null },
  submittedAt: '2026-11-30T10:00:00.000Z',
  deliveryStatus: 'in_review',
  deliveryStatusAt: '2026-11-30T10:00:00.000Z',
  lastSyncedAt: '2026-11-30T10:00:00.000Z',
  history: [{ status: 'in_review', source: 'submission', at: '2026-11-30T10:00:00.000Z' }],
  lastError: null,
  needsAttention: false,
  ...extra,
});

const processing = (extra = {}) =>
  adminOrderFixture({
    status: 'processing',
    actions: { transitions: ['shipped'], canCancel: true, canRecordPayment: false },
    courier: null,
    courierActions: actions(),
    ...extra,
  });

describe('admin order: Steadfast panel', () => {
  it('shows the amount to collect, confirms, sends and then shows the consignment', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    let order = processing();
    const api = mockApi({
      ...sessionAs(admin),
      [`GET /admin/orders/${ID}`]: () => apiResponse({ order }),
      [`POST /admin/orders/${ID}/courier/send`]: () => {
        order = processing({
          status: 'shipped',
          courier: sentCourier(),
          courierActions: actions({ canSend: false, canRefresh: true }),
        });
        return apiResponse({ order });
      },
    });
    render(`/admin/orders/${ID}`, admin);
    const card = (await screen.findByRole('heading', { name: 'Courier (Steadfast)' })).closest(
      'section',
    );
    expect(within(card).getByText(/Steadfast will collect/)).toHaveTextContent('৳81 on delivery');
    await user.click(within(card).getByRole('button', { name: 'Send to Steadfast' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('collects ৳81 on delivery');
    await user.click(within(dialog).getByRole('button', { name: 'Send to Steadfast' }));

    await waitFor(() =>
      expect(callsTo(api, `POST /admin/orders/${ID}/courier/send`)).toHaveLength(1),
    );
    expect(await within(card).findByText('900001')).toBeInTheDocument();
    expect(within(card).getByText('TRK900001')).toBeInTheDocument();
    expect(within(card).getAllByText('In review').length).toBeGreaterThan(0);
    expect(within(card).getByRole('button', { name: 'Refresh status' })).toBeInTheDocument();
    expect(
      within(card).queryByRole('button', { name: 'Send to Steadfast' }),
    ).not.toBeInTheDocument();
  });

  it('lists what blocks sending, and offers no button', async () => {
    const admin = staffUser();
    mockApi({
      ...sessionAs(admin),
      [`GET /admin/orders/${ID}`]: () =>
        apiResponse({
          order: processing({
            courierActions: actions({
              canSend: false,
              problems: [
                { code: 'phone', message: 'No valid Bangladeshi mobile number (01XXXXXXXXX).' },
              ],
            }),
          }),
        }),
    });
    render(`/admin/orders/${ID}`, admin);
    expect(await screen.findByText(/No valid Bangladeshi mobile number/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send to Steadfast' })).not.toBeInTheDocument();
  });

  it('after an unclear send: a warning and "Check with Steadfast" (never "Send")', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = mockApi({
      ...sessionAs(admin),
      [`GET /admin/orders/${ID}`]: () =>
        apiResponse({
          order: processing({
            courier: sentCourier({
              submissionStatus: 'uncertain',
              consignmentId: null,
              trackingCode: null,
              deliveryStatus: null,
              history: [],
              lastError: {
                message: 'Steadfast did not answer in time.',
                at: '2026-11-30T10:00:00Z',
              },
            }),
            courierActions: actions({ canSend: false, canReconcile: true }),
          }),
        }),
      [`POST /admin/orders/${ID}/courier/reconcile`]: () =>
        apiResponse({
          order: processing({
            status: 'shipped',
            courier: sentCourier(),
            courierActions: actions({ canSend: false }),
          }),
        }),
    });
    render(`/admin/orders/${ID}`, admin);
    expect(await screen.findByText('No clear answer from Steadfast')).toBeInTheDocument();
    expect(screen.getByText('Steadfast did not answer in time.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send to Steadfast' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Check with Steadfast' }));
    await waitFor(() =>
      expect(callsTo(api, `POST /admin/orders/${ID}/courier/reconcile`)).toHaveLength(1),
    );
    expect(await screen.findByText(/now linked to this order/)).toBeInTheDocument();
  });

  it('a courier outcome that needs attention is flagged; refresh errors are shown', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    mockApi({
      ...sessionAs(admin),
      [`GET /admin/orders/${ID}`]: () =>
        apiResponse({
          order: processing({
            status: 'shipped',
            courier: sentCourier({ deliveryStatus: 'partial_delivered', needsAttention: true }),
            courierActions: actions({ canSend: false, canRefresh: true }),
          }),
        }),
      [`POST /admin/orders/${ID}/courier/refresh`]: () =>
        apiError(
          429,
          'COURIER_REFRESH_TOO_SOON',
          'The status was checked moments ago. Try again in 20 seconds.',
        ),
    });
    render(`/admin/orders/${ID}`, admin);
    expect(await screen.findByText('Needs attention')).toBeInTheDocument();
    expect(screen.getByText(/no cancellation, restock or refund/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Refresh status' }));
    expect(await screen.findByText(/Try again in 20 seconds/)).toBeInTheDocument();
  });

  it('staff without order:update see the courier details but no buttons', async () => {
    const reader = staffWith([P.ORDER_READ]);
    mockApi({
      ...sessionAs(reader),
      [`GET /admin/orders/${ID}`]: () => apiResponse({ order: processing() }),
    });
    render(`/admin/orders/${ID}`, reader);
    expect(await screen.findByText(/Steadfast will collect/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send to Steadfast' })).not.toBeInTheDocument();
  });

  it('phone history from Steadfast, labelled as courier-provided', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    mockApi({
      ...sessionAs(admin),
      [`GET /admin/orders/${ID}`]: () => apiResponse({ order: processing() }),
      [`GET /admin/orders/${ID}/courier/fraud-check`]: () =>
        apiResponse({
          fraudCheck: {
            phone: '01712345678',
            totalParcels: 5,
            delivered: 4,
            cancelled: 1,
            reports: 0,
          },
        }),
    });
    render(`/admin/orders/${ID}`, admin);
    await user.click(await screen.findByRole('button', { name: 'Check phone' }));
    expect(await screen.findByText(/5 parcels, 4 delivered, 1 cancelled/)).toBeInTheDocument();
    expect(screen.getByText(/Courier-provided data from Steadfast/)).toBeInTheDocument();
  });
});

describe('admin order list: bulk send', () => {
  it('selects eligible orders, sends them and shows each result', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const rows = [
      adminOrderSummaryFixture({
        id: 'o1',
        orderNumber: 'ORD-1',
        status: 'processing',
        courier: null,
      }),
      adminOrderSummaryFixture({
        id: 'o2',
        orderNumber: 'ORD-2',
        status: 'confirmed',
        courier: null,
      }),
      adminOrderSummaryFixture({
        id: 'o3',
        orderNumber: 'ORD-3',
        status: 'pending',
        courier: null,
      }),
      adminOrderSummaryFixture({
        id: 'o4',
        orderNumber: 'ORD-4',
        status: 'shipped',
        courier: { submissionStatus: 'submitted', deliveryStatus: 'in_review', trackingCode: 'T4' },
      }),
    ];
    const api = mockApi({
      ...sessionAs(admin),
      'GET /admin/orders': () => apiPage(rows, pageMeta(4)),
      'POST /admin/courier/steadfast/bulk': () =>
        apiResponse({
          summary: { requested: 2, submitted: 1, failed: 1, uncertain: 0, skipped: 0 },
          results: [
            { orderId: 'o1', orderNumber: 'ORD-1', outcome: 'submitted', trackingCode: 'T1' },
            {
              orderId: 'o2',
              orderNumber: 'ORD-2',
              outcome: 'failed',
              reason: 'Steadfast refused the order: RECEIVER_PHONE_IS_REQUIRED',
            },
          ],
        }),
    });
    render('/admin/orders', admin);
    await screen.findByRole('link', { name: 'ORD-1' });
    expect(screen.getByRole('checkbox', { name: 'Select ORD-3' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Select ORD-4' })).toBeDisabled();
    expect(screen.getByText('T4')).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: /Select all orders/ }));
    const bar = screen.getByRole('region', { name: 'Bulk actions' });
    expect(bar).toHaveTextContent('2 selected');
    await user.click(within(bar).getByRole('button', { name: 'Send to Steadfast' }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Send to Steadfast' }));

    await waitFor(() => expect(callsTo(api, 'POST /admin/courier/steadfast/bulk')).toHaveLength(1));
    expect(callsTo(api, 'POST /admin/courier/steadfast/bulk')[0].data).toEqual({
      orderIds: ['o1', 'o2'],
    });
    const results = await screen.findByRole('dialog', { name: 'Steadfast bulk send' });
    expect(results).toHaveTextContent('1 sent, 1 refused, 0 without a clear answer, 0 skipped.');
    expect(within(results).getByText(/RECEIVER_PHONE_IS_REQUIRED/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).not.toBeInTheDocument();
  });

  it('no selection without order:update', async () => {
    const reader = staffWith([P.ORDER_READ]);
    mockApi({
      ...sessionAs(reader),
      'GET /admin/orders': () =>
        apiPage([adminOrderSummaryFixture({ status: 'processing', courier: null })], pageMeta(1)),
    });
    render('/admin/orders', reader);
    await screen.findByRole('link', { name: 'ORD-261129-7KX2QZ' });
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
