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

// Manual payments, customer side (Phase 8). Every value comes from mocked API responses shaped
// like the real DTOs; the UI never computes an amount itself.

const ada = customerUser();
const NUMBER = 'ORD-261129-7KX2QZ';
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
const bkash = {
  code: 'bkash',
  kind: 'manual',
  displayName: 'bKash',
  description: 'Send Money with bKash.',
  instructions: 'Use Send Money, not Payment.',
  accountNumber: '01700-000000',
  accountName: 'Shop Ltd',
  accountType: 'merchant',
  logo: null,
  requireTransactionId: true,
  requireSenderPhone: true,
  screenshotPolicy: 'optional',
};
const cod = {
  code: 'cod',
  kind: 'cash_on_delivery',
  displayName: 'Cash on delivery',
  description: 'Pay the courier.',
  instructions: '',
  accountNumber: null,
  logo: null,
  requireTransactionId: false,
  requireSenderPhone: false,
  screenshotPolicy: 'none',
};
const items = [cartLine({ id: 'l1', quantity: 2, lineTotal: 7600 })];
const shipping = {
  code: 'standard',
  name: 'Standard',
  description: '',
  fee: 500,
  freeOverAmount: null,
  estimatedDaysMin: 3,
  estimatedDaysMax: 5,
};

const quote = (body) =>
  apiResponse({
    quote: {
      items,
      itemCount: 2,
      address: home,
      shippingMethods: [shipping],
      shippingMethod: body.shippingMethod ? shipping : null,
      paymentMethods: [cod, bkash],
      paymentMethod: cod,
      totals: {
        currency: 'BDT',
        subtotal: 7600,
        discountTotal: 0,
        taxTotal: 0,
        shippingTotal: body.shippingMethod ? 500 : null,
        grandTotal: body.shippingMethod ? 8100 : null,
      },
      issues: body.shippingMethod ? [] : [{ code: 'shipping_method_required', message: 'x' }],
      canPlaceOrder: Boolean(body.shippingMethod),
    },
  });

const submission = (extra = {}) => ({
  id: 's0000000000000000000001',
  attempt: 1,
  method: {
    code: 'bkash',
    displayName: 'bKash',
    accountNumber: '01700-000000',
    accountType: 'merchant',
  },
  amount: 8100,
  currency: 'BDT',
  transactionId: '8N7A6B5C9D',
  senderPhone: '+8801712345678',
  reference: '',
  hasScreenshot: false,
  status: 'submitted',
  submittedAt: '2026-11-29T11:00:00.000Z',
  decidedAt: null,
  rejectionReason: '',
  ...extra,
});

/** A bKash order as GET /orders/:orderNumber returns it. */
const manualOrder = ({ paymentStatus = 'unpaid', submissions = [], canSubmit } = {}) =>
  orderFixture({
    paymentMethod: 'bkash',
    paymentMethodName: 'bKash',
    paymentKind: 'manual',
    paymentStatus,
    canCancel: paymentStatus === 'unpaid' || paymentStatus === 'rejected',
    payment: {
      kind: 'manual',
      method: (canSubmit ?? ['unpaid', 'rejected'].includes(paymentStatus)) ? bkash : null,
      amountDue: paymentStatus === 'paid' ? 0 : 8100,
      currency: 'BDT',
      canSubmit: canSubmit ?? ['unpaid', 'rejected'].includes(paymentStatus),
      submissions,
    },
  });

function api(extra = {}) {
  return mockApi(
    storefrontHandlers({
      'GET /auth/session': () => sessionResponse(ada),
      'GET /cart': () => apiResponse({ cart: cartBody(items) }),
      'GET /account/addresses': () => apiResponse({ addresses: [home] }),
      'POST /checkout/quote': ({ data }) => quote(data),
      ...extra,
    }),
  );
}
const renderOrder = () =>
  renderRoute(`/account/orders/${NUMBER}`, { preloadedState: signedInAs(ada) });

describe('checkout payment selection', () => {
  it('lists the available methods, explains a manual payment and sends only its code', async () => {
    const user = userEvent.setup();
    const mock = api({
      'POST /orders': () => apiResponse({ order: manualOrder(), replayed: false }, { status: 201 }),
      [`GET /orders/${NUMBER}`]: () => apiResponse({ order: manualOrder() }),
    });
    renderRoute('/checkout', { preloadedState: signedInAs(ada) });
    const codRadio = await screen.findByRole('radio', { name: /Cash on delivery/ });
    expect(codRadio).toBeChecked();
    expect(screen.queryByTestId('payment-instructions')).not.toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: /bKash/ }));
    const box = await screen.findByTestId('payment-instructions');
    expect(within(box).getByText('৳81')).toBeInTheDocument();
    expect(within(box).getByText('01700-000000')).toBeInTheDocument();
    expect(within(box).getByText(/Merchant/)).toBeInTheDocument();
    expect(within(box).getByText('Use Send Money, not Payment.')).toBeInTheDocument();
    expect(within(box).getByRole('button', { name: 'Copy the bKash number' })).toBeInTheDocument();
    expect(screen.getByText(/submit the transaction details/)).toBeInTheDocument();

    const place = screen.getByRole('button', { name: 'অর্ডার কনফার্ম করুন' });
    await waitFor(() => expect(place).toBeEnabled());
    await user.click(place);
    await waitFor(() => expect(callsTo(mock, 'POST /orders')).toHaveLength(1));
    const body = callsTo(mock, 'POST /orders')[0].data;
    expect(body.paymentMethod).toBe('bkash');
    expect(body).not.toHaveProperty('amount');
    expect(body).not.toHaveProperty('paymentStatus');
  });
});

describe('order payment panel', () => {
  it('unpaid: shows how much to send where, and submits only the typed details', async () => {
    const user = userEvent.setup();
    let order = manualOrder();
    const mock = api({
      [`GET /orders/${NUMBER}`]: () => apiResponse({ order }),
      [`POST /orders/${NUMBER}/payments`]: () => {
        order = manualOrder({ paymentStatus: 'submitted', submissions: [submission()] });
        return apiResponse({ submission: submission() }, { status: 201 });
      },
    });
    renderOrder();
    expect(await screen.findByText('Payment due')).toBeInTheDocument();
    expect(screen.getByTestId('payment-instructions')).toHaveTextContent('01700-000000');

    await user.type(screen.getByLabelText('Transaction ID (TrxID)'), '8n7a-6b5c9d');
    await user.type(screen.getByLabelText('Sender phone number'), '+8801712345678');
    await user.click(screen.getByRole('button', { name: 'Submit payment details' }));

    await waitFor(() => expect(callsTo(mock, `POST /orders/${NUMBER}/payments`)).toHaveLength(1));
    const sent = callsTo(mock, `POST /orders/${NUMBER}/payments`)[0].data;
    expect(sent).toBeInstanceOf(FormData);
    expect(sent.get('transactionId')).toBe('8n7a-6b5c9d');
    expect(sent.get('senderPhone')).toBe('+8801712345678');
    expect(sent.has('amount')).toBe(false);
    expect(sent.has('status')).toBe(false);
    expect(
      await screen.findByText('Payment Submitted — Awaiting Admin Verification'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Submit payment details' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('8N7A6B5C9D')).toBeInTheDocument();
  });

  it('screenshot: choose, see the file, refuse other types, remove, and send it', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const mock = api({
      [`GET /orders/${NUMBER}`]: () => apiResponse({ order: manualOrder() }),
      [`POST /orders/${NUMBER}/payments`]: () =>
        apiResponse({ submission: submission() }, { status: 201 }),
    });
    renderOrder();
    const input = await screen.findByLabelText('Payment screenshot (optional)');
    expect(screen.getByText(/Choose a screenshot/)).toBeInTheDocument();

    // Not an image: refused before anything is sent.
    await user.upload(input, new File(['%PDF'], 'receipt.pdf', { type: 'application/pdf' }));
    expect(await screen.findByText('Choose a JPEG, PNG, WebP or AVIF image')).toBeInTheDocument();

    const shot = new File([new Uint8Array(2048)], 'bkash.png', { type: 'image/png' });
    await user.upload(input, shot);
    expect(await screen.findByText('bkash.png')).toBeInTheDocument();
    expect(screen.getByText('2 KB · ready to send')).toBeInTheDocument();
    expect(screen.queryByText('Choose a JPEG, PNG, WebP or AVIF image')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.queryByText('bkash.png')).not.toBeInTheDocument();
    expect(screen.getByText(/Choose a screenshot/)).toBeInTheDocument();

    await user.upload(screen.getByLabelText('Payment screenshot (optional)'), shot);
    await user.type(screen.getByLabelText('Transaction ID (TrxID)'), 'ABC123456');
    await user.type(screen.getByLabelText('Sender phone number'), '+8801712345678');
    await user.click(screen.getByRole('button', { name: 'Submit payment details' }));
    await waitFor(() => expect(callsTo(mock, `POST /orders/${NUMBER}/payments`)).toHaveLength(1));
    expect(callsTo(mock, `POST /orders/${NUMBER}/payments`)[0].data.get('file')).toBe(shot);
  });

  it('validates required fields before sending anything', async () => {
    const user = userEvent.setup();
    const mock = api({ [`GET /orders/${NUMBER}`]: () => apiResponse({ order: manualOrder() }) });
    renderOrder();
    await user.click(await screen.findByRole('button', { name: 'Submit payment details' }));
    expect(await screen.findByText('Enter the transaction ID')).toBeInTheDocument();
    expect(screen.getByText('Enter the number you sent the money from')).toBeInTheDocument();
    expect(callsTo(mock, `POST /orders/${NUMBER}/payments`)).toHaveLength(0);
  });

  it('shows server errors such as a duplicate transaction id', async () => {
    const user = userEvent.setup();
    api({
      [`GET /orders/${NUMBER}`]: () => apiResponse({ order: manualOrder() }),
      [`POST /orders/${NUMBER}/payments`]: () =>
        apiError(
          409,
          'DUPLICATE_TRANSACTION_ID',
          'This transaction ID has already been submitted.',
          [{ path: 'body.transactionId', message: 'Already submitted' }],
        ),
    });
    renderOrder();
    await user.type(await screen.findByLabelText('Transaction ID (TrxID)'), 'ABC123456');
    await user.type(screen.getByLabelText('Sender phone number'), '+8801712345678');
    await user.click(screen.getByRole('button', { name: 'Submit payment details' }));
    expect(await screen.findByText('Already submitted')).toBeInTheDocument();
  });

  it('rejected: shows the reason and lets the customer resubmit', async () => {
    api({
      [`GET /orders/${NUMBER}`]: () =>
        apiResponse({
          order: manualOrder({
            paymentStatus: 'rejected',
            submissions: [
              submission({
                status: 'rejected',
                rejectionReason: 'The sender number does not match',
              }),
            ],
          }),
        }),
    });
    renderOrder();
    expect(await screen.findByText('Payment Rejected — Please Resubmit')).toBeInTheDocument();
    expect(screen.getAllByText(/The sender number does not match/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Submit payment details' })).toBeInTheDocument();
  });

  it('verified: confirms the payment and offers no form', async () => {
    api({
      [`GET /orders/${NUMBER}`]: () =>
        apiResponse({
          order: manualOrder({
            paymentStatus: 'paid',
            submissions: [submission({ status: 'verified' })],
          }),
        }),
    });
    renderOrder();
    expect(await screen.findByText('Payment Verified')).toBeInTheDocument();
    expect(screen.queryByTestId('payment-instructions')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Submit payment details' }),
    ).not.toBeInTheDocument();
    // Money was sent: no online cancellation.
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
  });

  it('a submitted payment can be withdrawn before review', async () => {
    const user = userEvent.setup();
    const mock = api({
      [`GET /orders/${NUMBER}`]: () =>
        apiResponse({
          order: manualOrder({ paymentStatus: 'submitted', submissions: [submission()] }),
        }),
      [`POST /orders/${NUMBER}/payments/s0000000000000000000001/withdraw`]: () =>
        apiResponse({ submission: submission({ status: 'withdrawn' }) }),
    });
    renderOrder();
    await user.click(await screen.findByRole('button', { name: 'Withdraw these details' }));
    await waitFor(() =>
      expect(
        callsTo(mock, `POST /orders/${NUMBER}/payments/s0000000000000000000001/withdraw`),
      ).toHaveLength(1),
    );
  });

  it('cash-on-delivery orders show no payment panel', async () => {
    api({ [`GET /orders/${NUMBER}`]: () => apiResponse({ order: orderFixture() }) });
    renderOrder();
    expect(await screen.findByText(NUMBER, { exact: false })).toBeInTheDocument();
    expect(screen.queryByText('Payment due')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Submit payment details' }),
    ).not.toBeInTheDocument();
  });
});
