import { Link } from 'react-router';
import { PAYMENT_SUBMISSION_STATUSES } from '@shop/shared/constants/commerce';
import { formatMoney } from '../../../lib/formatMoney.js';
import { useGetTopProductsQuery } from '../api/analyticsApi.js';
import { useListAuditLogsQuery } from '../api/auditApi.js';
import { useListInventoryQuery } from '../api/inventoryApi.js';
import { useListAdminOrdersQuery } from '../api/ordersApi.js';
import { useGetPaymentStatsQuery, useListAdminPaymentsQuery } from '../api/paymentsApi.js';
import { variantLabel } from '../catalogue/products/productValues.js';
import { OutcomeBadge, Pill } from '../components/AdminStatusBadge.jsx';
import { Time } from '../format.jsx';
import { auditActionLabel } from '../labels.js';
import { PAYMENT_STATUS_LABELS } from '../../orders/orderLabels.js';
import { OrderStatusPill } from '../orders/OrderBadges.jsx';
import { SubmissionStatusPill } from '../payments/PaymentBadges.jsx';
import { Widget, WidgetEmpty, WidgetError, WidgetLoading } from './DashboardWidget.jsx';
import { RECENT_ORDERS_ARGS, periodRange } from './periods.js';

const count = new Intl.NumberFormat('en');

/** Shared loading / error / empty handling of a widget body. */
function Body({ result, what, isEmpty, empty, children }) {
  if (result.isLoading) return <WidgetLoading label={`Loading ${what.toLowerCase()}…`} />;
  if (result.isError) return <WidgetError what={what} onRetry={result.refetch} />;
  if (isEmpty(result.data)) return <WidgetEmpty>{empty}</WidgetEmpty>;
  return children(result.data);
}

const Thumb = ({ image }) =>
  image ? (
    <img
      src={image.url}
      alt=""
      loading="lazy"
      className="size-10 shrink-0 rounded-md bg-slate-100 object-cover"
    />
  ) : (
    <span aria-hidden="true" className="size-10 shrink-0 rounded-md bg-slate-100" />
  );

const AVATAR_TONES = [
  'from-violet-400 to-indigo-500',
  'from-sky-400 to-blue-500',
  'from-amber-300 to-orange-500',
  'from-emerald-400 to-teal-500',
  'from-pink-400 to-rose-500',
];

/** Initials on a gradient disc (customers have no photos). */
function Avatar({ name }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
  const hash = [...name].reduce((sum, c) => sum + c.charCodeAt(0), 0);
  return (
    <span
      aria-hidden="true"
      className={`flex size-8 shrink-0 items-center justify-center rounded-full bg-linear-to-br text-xs font-semibold text-white shadow-sm ${AVATAR_TONES[hash % AVATAR_TONES.length]}`}
    >
      {initials || '?'}
    </span>
  );
}

const DOT_TONES = {
  paid: 'bg-emerald-500',
  unpaid: 'bg-amber-500',
  submitted: 'bg-sky-500',
  under_review: 'bg-indigo-500',
  rejected: 'bg-red-500',
};

/** Payment status as a coloured dot plus its label (never colour alone). */
function PaymentDot({ status }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-slate-700">
      <span
        aria-hidden="true"
        className={`size-2 rounded-full ${DOT_TONES[status] ?? 'bg-slate-400'}`}
      />
      {PAYMENT_STATUS_LABELS[status] ?? status}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------

/** `order:read`: the five latest orders, guests included. */
export function RecentOrders({ className }) {
  const result = useListAdminOrdersQuery(RECENT_ORDERS_ARGS);
  return (
    <Widget
      title="Recent orders"
      link={{ to: '/admin/orders', label: 'View all orders' }}
      className={className}
    >
      <Body
        result={result}
        what="Recent orders"
        isEmpty={(d) => !d.items.length}
        empty="No orders have been placed yet."
      >
        {(data) => (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <caption className="sr-only">The five most recent orders</caption>
              <thead className="bg-slate-50/80 text-left text-xs tracking-wide text-slate-500 uppercase">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-semibold">
                    Order
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">
                    Customer
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                    Amount
                  </th>
                  <th scope="col" className="hidden px-3 py-2.5 font-semibold md:table-cell">
                    Date
                  </th>
                  <th scope="col" className="hidden px-3 py-2.5 font-semibold sm:table-cell">
                    Payment
                  </th>
                  <th scope="col" className="px-5 py-2.5 font-semibold">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((order) => (
                  <tr key={order.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 whitespace-nowrap">
                      <Link
                        to={`/admin/orders/${order.id}`}
                        className="font-semibold text-indigo-600 hover:underline"
                      >
                        {order.orderNumber}
                      </Link>
                    </td>
                    <td className="max-w-56 px-3 py-3">
                      <div className="flex items-center gap-2.5">
                        <Avatar name={order.customer.name} />
                        <div className="min-w-0">
                          <span className="block truncate font-medium text-slate-800">
                            {order.customer.name}
                          </span>
                          {order.customer.isGuest && (
                            <span className="text-xs text-slate-500">Guest</span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap text-slate-900 tabular-nums">
                      {formatMoney(order.grandTotal, order.currency)}
                    </td>
                    <td className="hidden px-3 py-3 whitespace-nowrap text-slate-600 md:table-cell">
                      <Time value={order.placedAt} />
                    </td>
                    <td className="hidden px-3 py-3 whitespace-nowrap sm:table-cell">
                      <PaymentDot status={order.paymentStatus} />
                    </td>
                    <td className="px-5 py-3">
                      <OrderStatusPill status={order.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Body>
    </Widget>
  );
}

// ---------------------------------------------------------------------------------------------

function PaymentCounter({ label, value, to }) {
  return (
    <Link
      to={to}
      className="rounded-lg border border-slate-200 px-3 py-2.5 hover:border-slate-300 hover:bg-slate-50"
    >
      <span className="block text-xs text-slate-500">{label}</span>
      <span className="block text-xl font-semibold text-slate-900 tabular-nums">
        {count.format(value)}
      </span>
    </Link>
  );
}

/** `payment:read`: bKash/Nagad submissions waiting for staff, and the latest of them. */
export function PendingPayments({ className }) {
  const stats = useGetPaymentStatsQuery();
  const waiting = useListAdminPaymentsQuery({
    status: PAYMENT_SUBMISSION_STATUSES.SUBMITTED,
    limit: 4,
  });
  return (
    <Widget
      title="Pending payments"
      description="bKash / Nagad transactions to verify."
      link={{ to: '/admin/payments?status=submitted', label: 'Review' }}
      className={className}
    >
      <Body result={stats} what="Payment overview" isEmpty={() => false}>
        {(s) => (
          <div className="space-y-4 px-5 pb-5">
            <div className="grid grid-cols-2 gap-2">
              <PaymentCounter
                label="Awaiting review"
                value={s.submitted}
                to="/admin/payments?status=submitted"
              />
              <PaymentCounter
                label="Under review"
                value={s.underReview}
                to="/admin/payments?status=under_review"
              />
              <PaymentCounter
                label="Submitted today"
                value={s.submittedToday}
                to="/admin/payments"
              />
              <PaymentCounter
                label="Rejected"
                value={s.rejected}
                to="/admin/payments?status=rejected"
              />
            </div>
            {waiting.isLoading ? (
              <WidgetLoading label="Loading submissions…" rows={2} className="px-0 pb-0" />
            ) : waiting.isError ? (
              <p className="text-sm text-slate-600">The latest submissions could not be loaded.</p>
            ) : waiting.data.items.length === 0 ? (
              <p className="text-sm text-slate-600">Nothing is waiting for review.</p>
            ) : (
              <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {waiting.data.items.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <Link
                        to={`/admin/payments/${p.id}`}
                        className="text-sm font-medium text-slate-900 hover:underline"
                      >
                        {p.method.displayName} · {p.orderNumber}
                      </Link>
                      <p className="truncate text-xs text-slate-500">
                        {p.customer.name}
                        {p.customer.isGuest && ' (guest)'} · <Time value={p.submittedAt} />
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-sm font-medium text-slate-900 tabular-nums">
                        {formatMoney(p.amount, p.currency)}
                      </span>
                      <SubmissionStatusPill status={p.status} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Body>
    </Widget>
  );
}

// ---------------------------------------------------------------------------------------------

/** `analytics:read`: most units sold in the selected period. */
export function TopProducts({ period, className }) {
  const result = useGetTopProductsQuery({ period, limit: 5 });
  return (
    <Widget
      title="Top selling products"
      description={`By units sold, ${periodRange(period)}.`}
      className={className}
    >
      <Body
        result={result}
        what="Top selling products"
        isEmpty={(d) => !d.items.length}
        empty="No products were sold in this period."
      >
        {(data) => {
          const most = data.items[0].quantity;
          return (
            <ol className="space-y-3 px-5 pb-5">
              {data.items.map((p, i) => (
                <li key={p.productId} className="flex items-center gap-3">
                  <span className="w-4 shrink-0 text-sm font-semibold text-slate-400 tabular-nums">
                    {i + 1}
                  </span>
                  <Thumb image={p.image} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <Link
                        to={`/admin/products/${p.productId}`}
                        className="truncate text-sm font-medium text-slate-900 hover:underline"
                      >
                        {p.name}
                      </Link>
                      <span className="shrink-0 text-sm text-slate-900 tabular-nums">
                        {formatMoney(p.sales, data.currency)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <div aria-hidden="true" className="h-1.5 flex-1 rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-brand-600"
                          style={{ width: `${(p.quantity / most) * 100}%` }}
                        />
                      </div>
                      <span className="shrink-0 text-xs text-slate-500 tabular-nums">
                        {count.format(p.quantity)} sold
                      </span>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          );
        }}
      </Body>
    </Widget>
  );
}

// ---------------------------------------------------------------------------------------------

/** `inventory:read`: variants at or below their low-stock threshold, lowest first. */
export function LowStockAlerts({ className }) {
  const low = useListInventoryQuery({ stock: 'low', limit: 5 });
  const out = useListInventoryQuery({ stock: 'out', limit: 1 });
  const outCount = out.data?.pagination?.total ?? 0;
  return (
    <Widget
      title="Low stock alerts"
      link={{ to: '/admin/inventory?stock=low', label: 'View inventory' }}
      className={className}
    >
      {outCount > 0 && (
        <Link
          to="/admin/inventory?stock=out"
          className="mx-5 mb-3 flex items-center justify-between rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 ring-1 ring-red-200 ring-inset hover:bg-red-100"
        >
          <span>
            <span aria-hidden="true">⚠ </span>
            {count.format(outCount)} {outCount === 1 ? 'variant is' : 'variants are'} out of stock
          </span>
          <span className="font-medium">View</span>
        </Link>
      )}
      <Body
        result={low}
        what="Low stock alerts"
        isEmpty={(d) => !d.items.length}
        empty="No variant is running low."
      >
        {(data) => (
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {data.items.map((row) => (
              <li key={row.variantId} className="flex items-center gap-3 px-5 py-2.5">
                <Thumb image={row.image} />
                <div className="min-w-0 flex-1">
                  <Link
                    to={`/admin/products/${row.productId}`}
                    className="block truncate text-sm font-medium text-slate-900 hover:underline"
                  >
                    {row.productName}
                  </Link>
                  <p className="truncate text-xs text-slate-500">
                    {row.sku}
                    {variantLabel(row) && ` · ${variantLabel(row)}`}
                  </p>
                </div>
                <Pill tone="amber">{count.format(row.stock)} left</Pill>
              </li>
            ))}
          </ul>
        )}
      </Body>
    </Widget>
  );
}

// ---------------------------------------------------------------------------------------------

/** `audit:read`: the latest staff actions and security events. */
export function RecentActivity({ className }) {
  const result = useListAuditLogsQuery({ limit: 6 });
  return (
    <Widget
      title="Recent admin activity"
      link={{ to: '/admin/audit-logs', label: 'View audit log' }}
      className={className}
    >
      <Body
        result={result}
        what="Recent activity"
        isEmpty={(d) => !d.items.length}
        empty="No activity has been recorded yet."
      >
        {(data) => (
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {data.items.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                <div className="min-w-0">
                  <Link
                    to={`/admin/audit-logs/${entry.id}`}
                    className="text-sm font-medium text-slate-900 hover:underline"
                  >
                    {auditActionLabel(entry.action)}
                  </Link>
                  <p className="truncate text-xs text-slate-500">
                    {entry.actor.email ?? entry.actor.type} · <Time value={entry.createdAt} />
                  </p>
                </div>
                <OutcomeBadge outcome={entry.outcome} />
              </li>
            ))}
          </ul>
        )}
      </Body>
    </Widget>
  );
}
