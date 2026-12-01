import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLE_PERMISSIONS } from '@shop/shared/constants/roles';
import { apiError, callsTo, mockApi, renderRoute } from '../../../test/renderRoute.jsx';
import {
  apiPage,
  apiResponse,
  auditEntry,
  pageMeta,
  sessionAs,
  signedInStaff,
  staffUser,
  staffWith,
} from '../test/fixtures.js';
import {
  bucketLabel,
  bucketTitle,
  changeOf,
  labelledIndexes,
  niceMax,
  smoothPath,
} from './chartScale.js';

// TEST FIXTURES only: shapes follow GET /admin/analytics/*, /admin/orders, /admin/payments,
// /admin/inventory (docs/API_DOCUMENTATION.md).

const DAY = 24 * 3600 * 1000;
const dailyBuckets = (values = {}) =>
  Array.from({ length: 30 }, (_, i) => {
    const start = new Date(Date.UTC(2026, 9, 31, 18) + i * DAY).toISOString();
    const v = values[i] ?? {};
    return { start, orders: 0, sales: 0, revenue: 0, paidOrders: 0, ...v };
  });

const salesResponse = (period = 'daily', overrides = {}) =>
  apiResponse({
    sales: {
      period,
      from: '2026-10-31T18:00:00.000Z',
      to: '2026-11-29T12:00:00.000Z',
      timeZone: 'Asia/Dhaka',
      currency: 'BDT',
      buckets: dailyBuckets({
        29: { orders: 3, sales: 450_000, revenue: 125_000, paidOrders: 1 },
      }),
      totals: {
        orders: 3,
        sales: 450_000,
        revenue: 125_000,
        paidOrders: 1,
        averageOrderValue: 150_000,
      },
      allTime: { revenue: 9_876_500, paidOrders: 80 },
      otherCurrencyOrders: 0,
      ...overrides,
    },
  });

const topResponse = (items) =>
  apiResponse({ topProducts: { period: 'daily', currency: 'BDT', items } });

const orderRow = (overrides = {}) => ({
  id: 'e00000000000000000000001',
  orderNumber: 'ORD-AB12CD',
  customer: { name: 'Rahim Uddin', email: 'rahim@example.com', phone: null, isGuest: false },
  status: 'pending',
  paymentStatus: 'unpaid',
  placedAt: '2026-11-29T08:00:00.000Z',
  itemCount: 2,
  grandTotal: 250_000,
  currency: 'BDT',
  shippingMethod: 'Standard',
  ...overrides,
});

const paymentRow = {
  id: 'd00000000000000000000001',
  orderId: 'e00000000000000000000002',
  orderNumber: 'ORD-PAY001',
  customer: { id: null, isGuest: true, name: 'Karim', email: null },
  method: { code: 'bkash', displayName: 'bKash' },
  amount: 180_000,
  currency: 'BDT',
  transactionId: '8N7A6B5C9D',
  senderPhone: '+8801712345678',
  status: 'submitted',
  attempt: 1,
  hasScreenshot: false,
  submittedAt: '2026-11-29T09:00:00.000Z',
  decidedAt: null,
};

const stockRow = {
  productId: 'f00000000000000000000001',
  productName: 'Linen Shirt',
  productSlug: 'linen-shirt',
  productStatus: 'active',
  variantId: 'f10000000000000000000001',
  sku: 'LIN-M-BLUE',
  optionValues: { Size: 'M', Color: 'Blue' },
  stock: 2,
  lowStockThreshold: 5,
  stockStatus: 'low',
  variantStatus: 'active',
  image: null,
  updatedAt: '2026-11-28T09:00:00.000Z',
};

/** Every dashboard endpoint with data. */
const fullHandlers = () => ({
  'GET /admin/analytics/sales': (config) => salesResponse(config.params.period),
  'GET /admin/analytics/top-products': () =>
    topResponse([
      {
        productId: 'f00000000000000000000002',
        name: 'Cotton Panjabi',
        slug: 'cotton-panjabi',
        image: null,
        quantity: 14,
        sales: 2_100_000,
        orders: 9,
      },
      {
        productId: 'f00000000000000000000003',
        name: 'Silk Saree',
        slug: 'silk-saree',
        image: null,
        quantity: 7,
        sales: 3_500_000,
        orders: 6,
      },
    ]),
  'GET /admin/orders': (config) =>
    config.params.status === 'pending'
      ? apiPage([], pageMeta(4))
      : apiPage(
          [
            orderRow(),
            orderRow({
              id: 'e00000000000000000000003',
              orderNumber: 'ORD-GUEST1',
              customer: { name: 'Walk-in Buyer', email: null, phone: null, isGuest: true },
              status: 'delivered',
              grandTotal: 99_000,
            }),
          ],
          pageMeta(57),
        ),
  'GET /admin/products': (config) => apiPage([], pageMeta(config.params.status ? 30 : 42)),
  'GET /admin/payments/stats': () =>
    apiResponse({
      stats: {
        total: 20,
        pending: 3,
        submitted: 2,
        underReview: 1,
        verified: 15,
        rejected: 2,
        submittedToday: 1,
        verifiedAmount: 1_000_000,
        currency: 'BDT',
      },
    }),
  'GET /admin/payments': () => apiPage([paymentRow], pageMeta(2)),
  'GET /admin/inventory': (config) =>
    config.params.stock === 'out' ? apiPage([], pageMeta(3)) : apiPage([stockRow], pageMeta(1)),
  'GET /admin/audit-logs': () =>
    apiPage([auditEntry()], { limit: 6, hasNextPage: false, nextCursor: null }),
  'GET /admin/staff': () => apiPage([], pageMeta(0)),
});

const summary = () => screen.findByRole('list', { name: 'Summary' });
const widget = async (name) =>
  (await screen.findByRole('heading', { name, level: 2 })).closest('section');

describe('chart scale helpers', () => {
  it('rounds the axis up to a nice number', () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(7)).toBe(10);
    expect(niceMax(120_000)).toBe(200_000);
    expect(niceMax(230)).toBe(250);
    expect(niceMax(500)).toBe(500);
  });

  it('labels about eight buckets, always the latest, in the store time zone', () => {
    const daily = labelledIndexes(30);
    expect(daily.has(29)).toBe(true);
    expect(daily.size).toBeLessThanOrEqual(8);
    expect([...labelledIndexes(5)]).toEqual([0, 1, 2, 3, 4]);
    // 18:00 UTC is midnight in Dhaka: the next local day.
    expect(bucketLabel('daily', '2026-11-28T18:00:00.000Z')).toBe('29 Nov');
    expect(bucketTitle('weekly', '2026-11-27T18:00:00.000Z')).toBe('Week of 28 Nov 2026');
    expect(bucketTitle('monthly', '2026-10-31T18:00:00.000Z')).toBe('November 2026');
    expect(bucketLabel('yearly', '2025-12-31T18:00:00.000Z')).toBe('2026');
  });
});

describe('admin dashboard', () => {
  it('Super Admin sees every widget filled from the API', async () => {
    const user = staffUser();
    mockApi({ ...sessionAs(user), ...fullHandlers() });
    renderRoute('/admin', { preloadedState: signedInStaff(user) });

    const cards = await summary();
    const card = (label) => within(cards).getByText(label).closest('a');
    await waitFor(() => expect(card('Total revenue')).toHaveTextContent('৳98,765'));
    expect(card('Total revenue')).toHaveTextContent('৳1,250 in the last 30 days');
    await waitFor(() => expect(card('Total orders')).toHaveTextContent('57'));
    expect(card('Pending orders')).toHaveTextContent('4');
    expect(card('Pending orders')).toHaveAttribute('href', '/admin/orders?status=pending');
    await waitFor(() => expect(card('Total products')).toHaveTextContent('42'));
    expect(card('Total products')).toHaveTextContent('30 published');

    const sales = await widget('Sales analytics');
    expect((await within(sales).findAllByText('৳4,500')).length).toBeGreaterThan(0);
    expect(within(sales).getByText('৳1,500')).toBeInTheDocument(); // average order
    expect(within(sales).getByTestId('area-chart')).toBeInTheDocument();

    const orders = await widget('Recent orders');
    const rows = await within(orders).findAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(within(rows[2]).getByText('Guest')).toBeInTheDocument();
    expect(within(rows[2]).getByText('৳990')).toBeInTheDocument();
    expect(within(rows[1]).getByRole('link', { name: 'ORD-AB12CD' })).toHaveAttribute(
      'href',
      '/admin/orders/e00000000000000000000001',
    );

    const payments = await widget('Pending payments');
    expect(
      await within(payments).findByRole('link', { name: 'bKash · ORD-PAY001' }),
    ).toHaveAttribute('href', '/admin/payments/d00000000000000000000001');
    expect(within(payments).getByText('৳1,800')).toBeInTheDocument();
    expect(within(payments).getByText(/Karim \(guest\)/)).toBeInTheDocument();

    const top = await widget('Top selling products');
    const items = await within(top).findAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Cotton Panjabi');
    expect(items[0]).toHaveTextContent('14 sold');

    const stock = await widget('Low stock alerts');
    expect(await within(stock).findByText('Linen Shirt')).toBeInTheDocument();
    expect(within(stock).getByText('2 left')).toBeInTheDocument();
    expect(
      within(stock).getByRole('link', { name: /3 variants are out of stock/ }),
    ).toHaveAttribute('href', '/admin/inventory?stock=out');

    const activity = await widget('Recent admin activity');
    expect(await within(activity).findByText('grace@example.com', { exact: false })).toBeVisible();

    // The existing panels are still there.
    expect(screen.getByRole('heading', { name: 'Your account' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Admin areas' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Coming in later phases' })).toBeInTheDocument();
  });

  it('the period filter asks the API again and is kept in the URL', async () => {
    const userEv = userEvent.setup();
    const user = staffWith([P.ANALYTICS_READ]);
    const api = mockApi({ ...sessionAs(user), ...fullHandlers() });
    const { router } = renderRoute('/admin', { preloadedState: signedInStaff(user) });
    const sales = await widget('Sales analytics');
    await within(sales).findAllByText('৳4,500');
    const daily = within(sales).getByRole('button', { name: 'Daily' });
    expect(daily).toHaveAttribute('aria-pressed', 'true');

    await userEv.click(within(sales).getByRole('button', { name: 'Monthly' }));
    await waitFor(() => expect(router.state.location.search).toBe('?period=monthly'));
    await waitFor(() =>
      expect(callsTo(api, 'GET /admin/analytics/sales').map((c) => c.params.period)).toContain(
        'monthly',
      ),
    );
    expect(callsTo(api, 'GET /admin/analytics/top-products').map((c) => c.params.period)).toContain(
      'monthly',
    );
    expect(within(sales).getByRole('button', { name: 'Monthly' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(sales).getByText('Store time (Dhaka), last 12 months.')).toBeInTheDocument();

    // The chart metric switch and the table view.
    await userEv.click(within(sales).getByRole('button', { name: 'Orders' }));
    expect(within(sales).getByRole('button', { name: 'Orders' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await userEv.click(within(sales).getByRole('button', { name: 'Show as table' }));
    expect(within(sales).getByRole('button', { name: 'Hide table' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('a deep link with ?period=yearly opens that period', async () => {
    const user = staffWith([P.ANALYTICS_READ]);
    const api = mockApi({ ...sessionAs(user), ...fullHandlers() });
    renderRoute('/admin?period=yearly', { preloadedState: signedInStaff(user) });
    await widget('Sales analytics');
    await waitFor(() =>
      expect(callsTo(api, 'GET /admin/analytics/sales')[0].params).toEqual({ period: 'yearly' }),
    );
  });

  it('order managers see orders and payments, but no revenue or analytics requests', async () => {
    const user = staffWith(SYSTEM_ROLE_PERMISSIONS.order_manager, {
      role: 'order_manager',
      roleName: 'Order Manager',
    });
    const api = mockApi({ ...sessionAs(user), ...fullHandlers() });
    renderRoute('/admin', { preloadedState: signedInStaff(user) });
    const cards = await summary();
    expect(within(cards).getByText('Total orders')).toBeInTheDocument();
    expect(within(cards).getByText('Pending orders')).toBeInTheDocument();
    expect(within(cards).queryByText('Total revenue')).not.toBeInTheDocument();
    expect(within(cards).queryByText('Total products')).not.toBeInTheDocument();
    expect(await widget('Recent orders')).toBeInTheDocument();
    expect(await widget('Pending payments')).toBeInTheDocument();
    expect(await widget('Low stock alerts')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sales analytics' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Top selling products' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Recent admin activity' }),
    ).not.toBeInTheDocument();
    expect(callsTo(api, 'GET /admin/analytics/sales')).toHaveLength(0);
    expect(callsTo(api, 'GET /admin/analytics/top-products')).toHaveLength(0);
    expect(callsTo(api, 'GET /admin/audit-logs')).toHaveLength(0);
    expect(callsTo(api, 'GET /admin/products')).toHaveLength(0);
  });

  it('catalogue managers see products and stock only', async () => {
    const user = staffWith(SYSTEM_ROLE_PERMISSIONS.catalog_manager);
    const api = mockApi({ ...sessionAs(user), ...fullHandlers() });
    renderRoute('/admin', { preloadedState: signedInStaff(user) });
    const cards = await summary();
    expect(within(cards).getAllByRole('listitem')).toHaveLength(1);
    expect(within(cards).getByText('Total products')).toBeInTheDocument();
    expect(await widget('Low stock alerts')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Recent orders' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Pending payments' })).not.toBeInTheDocument();
    expect(callsTo(api, 'GET /admin/orders')).toHaveLength(0);
    expect(callsTo(api, 'GET /admin/payments/stats')).toHaveLength(0);
  });

  it('a failed widget shows its own error and retry; the others still load', async () => {
    const userEv = userEvent.setup();
    const user = staffUser();
    let fail = true;
    mockApi({
      ...sessionAs(user),
      ...fullHandlers(),
      'GET /admin/analytics/sales': (config) =>
        fail ? apiError(500, 'INTERNAL_ERROR', 'Boom') : salesResponse(config.params.period),
    });
    renderRoute('/admin', { preloadedState: signedInStaff(user) });
    const sales = await widget('Sales analytics');
    expect(await within(sales).findByRole('alert')).toHaveTextContent(
      'Sales analytics could not be loaded.',
    );
    const cards = await summary();
    await waitFor(() =>
      expect(within(cards).getByText('Total revenue').closest('a')).toHaveTextContent(
        'Unavailable right now.',
      ),
    );
    expect(await within(await widget('Recent orders')).findByText('ORD-AB12CD')).toBeVisible();

    fail = false;
    await userEv.click(within(sales).getByRole('button', { name: 'Try again' }));
    expect((await within(sales).findAllByText('৳4,500')).length).toBeGreaterThan(0);
  });

  it('an empty store shows empty states, not invented numbers', async () => {
    const user = staffUser();
    mockApi({
      ...sessionAs(user),
      ...fullHandlers(),
      'GET /admin/analytics/sales': (config) =>
        salesResponse(config.params.period, {
          buckets: dailyBuckets(),
          totals: { orders: 0, sales: 0, revenue: 0, paidOrders: 0, averageOrderValue: 0 },
          allTime: { revenue: 0, paidOrders: 0 },
        }),
      'GET /admin/analytics/top-products': () => topResponse([]),
      'GET /admin/orders': () => apiPage([], pageMeta(0)),
      'GET /admin/payments': () => apiPage([], pageMeta(0)),
      'GET /admin/inventory': () => apiPage([], pageMeta(0)),
      'GET /admin/audit-logs': () =>
        apiPage([], { limit: 6, hasNextPage: false, nextCursor: null }),
    });
    renderRoute('/admin', { preloadedState: signedInStaff(user) });
    expect(
      await within(await widget('Recent orders')).findByText('No orders have been placed yet.'),
    ).toBeInTheDocument();
    expect(
      await within(await widget('Top selling products')).findByText(
        'No products were sold in this period.',
      ),
    ).toBeInTheDocument();
    expect(
      await within(await widget('Low stock alerts')).findByText('No variant is running low.'),
    ).toBeInTheDocument();
    expect(
      await within(await widget('Pending payments')).findByText('Nothing is waiting for review.'),
    ).toBeInTheDocument();
    expect(
      await within(await widget('Recent admin activity')).findByText(
        'No activity has been recorded yet.',
      ),
    ).toBeInTheDocument();
    const cards = await summary();
    await waitFor(() =>
      expect(within(cards).getByText('Total revenue').closest('a')).toHaveTextContent('৳0'),
    );
  });
});

describe('trend helpers', () => {
  it('compares the latest bucket with the one before, never against zero', () => {
    expect(changeOf([100, 150])).toBe(50);
    expect(changeOf([5, 200, 100])).toBe(-50);
    expect(changeOf([0, 100])).toBeNull();
    expect(changeOf([100])).toBeNull();
    expect(changeOf(undefined)).toBeNull();
  });

  it('the smooth line passes through every point', () => {
    const path = smoothPath([
      [0, 10],
      [10, 0],
      [20, 10],
    ]);
    expect(path.startsWith('M0,10')).toBe(true);
    expect(path).toContain(' 10,0C');
    expect(path.endsWith(' 20,10')).toBe(true);
  });
});
