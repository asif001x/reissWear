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
import {
  apiPage,
  pageMeta,
  sessionAs,
  signedInStaff,
  staffUser,
  staffWith,
} from '../test/fixtures.js';

// Admin payment verification and payment methods (Phase 8), against mocked API responses
// shaped like the real DTOs (payments.service.js / paymentMethods.service.js).

const FORBIDDEN = "You don't have access";
const PID = 'p0000000000000000000000a';
const summary = (extra = {}) => ({
  id: PID,
  orderId: 'o0000000000000000000000a',
  orderNumber: 'ORD-261129-7KX2QZ',
  customer: { id: 'u1', name: 'Ada Lovelace', email: 'ada@example.com' },
  method: { code: 'bkash', displayName: 'bKash' },
  amount: 8100,
  currency: 'BDT',
  transactionId: '8N7A6B5C9D',
  senderPhone: '+8801712345678',
  status: 'submitted',
  attempt: 1,
  hasScreenshot: true,
  submittedAt: '2026-11-29T11:00:00.000Z',
  decidedAt: null,
  ...extra,
});
const detail = (extra = {}) => {
  const payment = {
    ...summary(),
    method: {
      code: 'bkash',
      displayName: 'bKash',
      accountNumber: '01700-000000',
      accountType: 'merchant',
      methodId: 'm1',
      kind: 'manual',
    },
    reference: '',
    screenshot: { mimeType: 'image/webp', sizeBytes: 1000, width: 40, height: 60 },
    rejectionReason: '',
    verificationNote: '',
    reviewStartedAt: null,
    reviewStartedBy: null,
    decidedBy: null,
    statusHistory: [
      {
        from: null,
        to: 'submitted',
        actorType: 'customer',
        actor: null,
        note: '',
        at: '2026-11-29T11:00:00.000Z',
      },
    ],
    ...extra,
  };
  return apiResponse({
    payment,
    order: {
      id: 'o0000000000000000000000a',
      orderNumber: 'ORD-261129-7KX2QZ',
      status: 'pending',
      paymentStatus: payment.status === 'verified' ? 'paid' : 'submitted',
      paymentMethod: 'bKash',
      totals: { currency: 'BDT', grandTotal: 8100 },
      customer: { name: 'Ada Lovelace', email: 'ada@example.com', phone: '+44 20 7946 0958' },
      placedAt: '2026-11-29T10:00:00.000Z',
    },
    history: [payment],
    sameTransactionId: [],
  });
};
const STATS = {
  total: 7,
  pending: 2,
  submitted: 1,
  underReview: 1,
  verified: 4,
  rejected: 1,
  submittedToday: 3,
  verifiedAmount: 32400,
  currency: 'BDT',
};
const method = (extra = {}) => ({
  id: 'm1',
  code: 'bkash',
  kind: 'manual',
  displayName: 'bKash',
  description: '',
  instructions: '',
  accountNumber: '01700-000000',
  accountName: '',
  accountType: 'merchant',
  logo: null,
  requireTransactionId: true,
  requireSenderPhone: true,
  screenshotPolicy: 'optional',
  status: 'active',
  sortOrder: 1,
  builtIn: false,
  provider: null,
  integrated: null,
  checkout: { offered: true, reason: null },
  usage: { orders: 3, submissions: 2 },
  ...extra,
});
const codMethod = method({
  id: 'm0',
  code: 'cod',
  kind: 'cash_on_delivery',
  displayName: 'Cash on delivery',
  accountNumber: '',
  accountType: null,
  builtIn: true,
  sortOrder: 0,
  usage: { orders: 12, submissions: 0 },
});

const sslMethod = method({
  id: 'm3',
  code: 'sslcommerz',
  kind: 'gateway',
  provider: 'sslcommerz',
  integrated: false,
  displayName: 'SSLCommerz',
  accountNumber: '',
  accountType: null,
  requireTransactionId: false,
  requireSenderPhone: false,
  screenshotPolicy: 'none',
  status: 'inactive',
  sortOrder: 3,
  checkout: { offered: false, reason: 'gateway_not_integrated' },
  usage: { orders: 0, submissions: 0 },
});

const adminApi = (user, extra = {}) => mockApi({ ...sessionAs(user), ...extra });
const render = (path, user) => renderRoute(path, { preloadedState: signedInStaff(user) });

describe('payments dashboard', () => {
  it('shows totals, lists submissions and sends whitelisted filters', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = adminApi(admin, {
      'GET /admin/payments': () => apiPage([summary()], pageMeta(1)),
      'GET /admin/payments/stats': () => apiResponse({ stats: STATS }),
      'GET /admin/payment-methods': () => apiResponse({ methods: [codMethod, method()] }),
    });
    const { router } = render('/admin/payments', admin);
    const totals = await screen.findByRole('region', { name: 'Payment totals' });
    expect(await within(totals).findByText('৳324')).toBeInTheDocument();
    expect(within(totals).getByText('Pending verification').nextSibling).toHaveTextContent('2');
    const link = await screen.findByRole('link', { name: 'ORD-261129-7KX2QZ' });
    expect(link).toHaveAttribute('href', `/admin/payments/${PID}`);
    const row = link.closest('tr');
    expect(within(row).getByText('8N7A6B5C9D')).toBeInTheDocument();
    expect(within(row).getByText('Submitted')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Status'), 'under_review');
    await user.selectOptions(await screen.findByLabelText('Method'), 'bkash');
    await user.type(screen.getByLabelText('Search payments'), 'ord-2611');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(router.state.location.search).toContain('q=ord-2611'));
    await waitFor(() =>
      expect(callsTo(api, 'GET /admin/payments').at(-1).params).toEqual({
        page: 1,
        limit: 20,
        status: 'under_review',
        method: 'bkash',
        orderNumber: 'ord-2611',
      }),
    );
    await user.clear(screen.getByLabelText('Search payments'));
    await user.type(screen.getByLabelText('Search payments'), '8n7a6b');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() =>
      expect(callsTo(api, 'GET /admin/payments').at(-1).params.transactionId).toBe('8n7a6b'),
    );
  });

  it('staff without payment:read are refused (UI) and never call the API', async () => {
    const catalog = staffWith([P.PRODUCT_READ]);
    const api = adminApi(catalog);
    render('/admin/payments', catalog);
    expect(await screen.findByText(FORBIDDEN)).toBeInTheDocument();
    expect(callsTo(api, 'GET /admin/payments')).toHaveLength(0);
  });
});

describe('payment verification', () => {
  it('approves after confirmation and shows the receiving account and screenshot', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    let response = detail();
    const api = adminApi(admin, {
      [`GET /admin/payments/${PID}`]: () => response,
      [`POST /admin/payments/${PID}/approve`]: () => {
        response = detail({
          status: 'verified',
          decidedBy: { id: 's1', name: 'Linus Verifier' },
          decidedAt: '2026-11-29T12:00:00.000Z',
        });
        return response;
      },
    });
    render(`/admin/payments/${PID}`, admin);
    expect(await screen.findByText('bKash 01700-000000 (Merchant)')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Payment screenshot/ })).toHaveAttribute(
      'src',
      `/api/v1/admin/payments/${PID}/screenshot`,
    );
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('8N7A6B5C9D');
    await user.type(within(dialog).getByLabelText(/Note/), 'Found in merchant app');
    await user.click(within(dialog).getByRole('button', { name: 'Approve payment' }));
    await waitFor(() =>
      expect(callsTo(api, `POST /admin/payments/${PID}/approve`)).toHaveLength(1),
    );
    expect(callsTo(api, `POST /admin/payments/${PID}/approve`)[0].data).toEqual({
      note: 'Found in merchant app',
    });
    expect((await screen.findAllByText(/Linus Verifier/)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('rejecting needs a reason; a conflict (already decided) is shown in the dialog', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = adminApi(admin, {
      [`GET /admin/payments/${PID}`]: () => detail(),
      [`POST /admin/payments/${PID}/reject`]: () =>
        apiError(409, 'PAYMENT_STATE_CONFLICT', 'This payment has already been verified.'),
    });
    render(`/admin/payments/${PID}`, admin);
    await user.click(await screen.findByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Reject payment' }));
    expect(await within(dialog).findByText(/at least 3 characters/)).toBeInTheDocument();
    expect(callsTo(api, `POST /admin/payments/${PID}/reject`)).toHaveLength(0);
    await user.type(within(dialog).getByLabelText(/Reason/), 'Amount does not match');
    await user.click(within(dialog).getByRole('button', { name: 'Reject payment' }));
    expect(
      await within(dialog).findByText('This payment has already been verified.'),
    ).toBeInTheDocument();
    expect(callsTo(api, `POST /admin/payments/${PID}/reject`)[0].data).toEqual({
      reason: 'Amount does not match',
    });
  });

  it('read-only staff (support) see the payment but no decision buttons', async () => {
    const support = staffWith([P.PAYMENT_READ, P.ORDER_READ]);
    adminApi(support, { [`GET /admin/payments/${PID}`]: () => detail() });
    render(`/admin/payments/${PID}`, support);
    expect((await screen.findAllByText('8N7A6B5C9D')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start review' })).not.toBeInTheDocument();
  });

  it('warns when the transaction id was used before', async () => {
    const admin = staffUser();
    adminApi(admin, {
      [`GET /admin/payments/${PID}`]: () => {
        const res = detail();
        res.data.data.sameTransactionId = [
          summary({ id: 'p2', orderNumber: 'ORD-261128-AAAAAA', status: 'rejected' }),
        ];
        return res;
      },
    });
    render(`/admin/payments/${PID}`, admin);
    expect(await screen.findByText('This transaction ID was submitted before')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'ORD-261128-AAAAAA' })).toBeInTheDocument();
  });
});

describe('payment methods', () => {
  it('lists methods with usage and enables/disables them', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = adminApi(admin, {
      'GET /admin/payment-methods': () =>
        apiResponse({ methods: [codMethod, method({ status: 'inactive' })] }),
      'PATCH /admin/payment-methods/m1': () => apiResponse({ method: method() }),
    });
    render('/admin/payment-methods', admin);
    const list = await screen.findByRole('list', { name: 'Payment methods' });
    expect(within(list).getByText('01700-000000')).toBeInTheDocument();
    expect(within(list).getByText(/Used by 3 orders · 2 submissions/)).toBeInTheDocument();
    // Used methods cannot be deleted (only deactivated).
    expect(within(list).queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    await user.click(within(list).getByRole('button', { name: 'Enable' }));
    await waitFor(() => expect(callsTo(api, 'PATCH /admin/payment-methods/m1')).toHaveLength(1));
    expect(callsTo(api, 'PATCH /admin/payment-methods/m1')[0].data).toEqual({ status: 'active' });
  });

  it('edits the receiving account; COD only shows its text fields', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const api = adminApi(admin, {
      'GET /admin/payment-methods': () => apiResponse({ methods: [codMethod, method()] }),
      'PATCH /admin/payment-methods/m1': () => apiResponse({ method: method() }),
    });
    render('/admin/payment-methods', admin);
    const editButtons = await screen.findAllByRole('button', { name: 'Edit' });
    await user.click(editButtons[0]);
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText(/Receiving account number/)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getAllByRole('button', { name: 'Edit' })[1]);
    dialog = await screen.findByRole('dialog');
    const number = within(dialog).getByLabelText(/Receiving account number/);
    await user.clear(number);
    await user.type(number, '01800-111111');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo(api, 'PATCH /admin/payment-methods/m1')).toHaveLength(1));
    expect(callsTo(api, 'PATCH /admin/payment-methods/m1')[0].data).toMatchObject({
      accountNumber: '01800-111111',
      requireTransactionId: true,
    });
  });

  it('shows SSLCommerz as a disabled, not-integrated gateway that cannot be enabled or deleted', async () => {
    const user = userEvent.setup();
    const admin = staffUser();
    const unconfigured = method({
      accountNumber: '',
      checkout: { offered: false, reason: 'missing_account' },
      usage: { orders: 0, submissions: 0 },
    });
    adminApi(admin, {
      'GET /admin/payment-methods': () =>
        apiResponse({ methods: [codMethod, unconfigured, sslMethod] }),
    });
    render('/admin/payment-methods', admin);
    const list = await screen.findByRole('list', { name: 'Payment methods' });
    const [, bkash, ssl] = within(list).getAllByRole('listitem');

    // bKash: enabled by default, but customers only see it once a number is entered.
    expect(within(bkash).getByText('Enabled')).toBeInTheDocument();
    expect(
      within(bkash).getByText(/not shown at checkout until a receiving account number/),
    ).toBeInTheDocument();

    expect(within(ssl).getByText('SSLCommerz')).toBeInTheDocument();
    expect(within(ssl).getByText('Disabled')).toBeInTheDocument();
    expect(within(ssl).getByText('Gateway · not integrated')).toBeInTheDocument();
    expect(
      within(ssl).getByText(/cannot be enabled and is never shown at checkout/),
    ).toBeInTheDocument();
    expect(within(ssl).queryByRole('button', { name: 'Enable' })).not.toBeInTheDocument();
    expect(within(ssl).queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(within(ssl).queryByText(/TrxID/)).not.toBeInTheDocument();

    // Its configuration stays viewable; only the name and description are editable.
    await user.click(within(ssl).getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/integration is not\s+implemented yet/)).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/Receiving account number/)).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/Instructions/)).not.toBeInTheDocument();
  });

  it('read-only staff see methods without any change buttons', async () => {
    const orderManager = staffWith([P.PAYMENT_METHOD_READ, P.PAYMENT_READ]);
    adminApi(orderManager, {
      'GET /admin/payment-methods': () => apiResponse({ methods: [codMethod, method()] }),
    });
    render('/admin/payment-methods', orderManager);
    await screen.findByRole('list', { name: 'Payment methods' });
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Enable|Disable/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New method' })).not.toBeInTheDocument();
  });
});
