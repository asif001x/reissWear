import { Link } from 'react-router';
import { PAYMENT_SUBMISSION_STATUSES } from '@shop/shared/constants/commerce';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import Input from '../../../components/ui/Input.jsx';
import Select from '../../../components/ui/Select.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { formatMoney } from '../../../lib/formatMoney.js';
import { SUBMISSION_STATUS_LABELS } from '../../orders/orderLabels.js';
import {
  useGetPaymentStatsQuery,
  useListAdminPaymentsQuery,
  useListPaymentMethodsQuery,
} from '../api/paymentsApi.js';
import AdminCard from '../components/AdminCard.jsx';
import AdminPageHeader from '../components/AdminPageHeader.jsx';
import AdminPagination from '../components/AdminPagination.jsx';
import AdminSearchFilters from '../components/AdminSearchFilters.jsx';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../components/AdminStates.jsx';
import AdminTable from '../components/AdminTable.jsx';
import PermissionGuard from '../components/PermissionGuard.jsx';
import { Time } from '../format.jsx';
import { useListParams } from '../useListParams.js';
import { SubmissionStatusPill } from './PaymentBadges.jsx';

const PAGE_SIZE = 20;
const FILTERS = ['q', 'status', 'method', 'from', 'to', 'email', 'name', 'sort'];
const SORT_LABELS = {
  '-submittedAt': 'Newest first',
  submittedAt: 'Oldest first',
  '-amount': 'Highest amount',
  amount: 'Lowest amount',
};

const columns = [
  {
    key: 'order',
    header: 'Order',
    render: (p) => (
      <div className="min-w-0">
        <Link
          to={`/admin/payments/${p.id}`}
          className="font-medium text-slate-900 hover:text-brand-700 hover:underline"
        >
          {p.orderNumber}
        </Link>
        <p className="text-xs text-slate-500">
          {p.method.displayName}
          {p.attempt > 1 && ` · attempt ${p.attempt}`}
        </p>
      </div>
    ),
  },
  {
    key: 'customer',
    header: 'Customer',
    className: 'hidden md:table-cell',
    render: (p) => (
      <div className="min-w-0">
        <p className="text-slate-900">{p.customer.name}</p>
        <p className="truncate text-xs text-slate-500">
          {p.customer.isGuest
            ? `Guest${p.customer.email ? ` · ${p.customer.email}` : ''}`
            : p.customer.email}
        </p>
      </div>
    ),
  },
  {
    key: 'transaction',
    header: 'Transaction ID',
    render: (p) => <span className="font-mono text-xs">{p.transactionId ?? '—'}</span>,
  },
  {
    key: 'amount',
    header: 'Amount',
    render: (p) => <span className="tabular-nums">{formatMoney(p.amount, p.currency)}</span>,
  },
  { key: 'status', header: 'Status', render: (p) => <SubmissionStatusPill status={p.status} /> },
  {
    key: 'submittedAt',
    header: 'Submitted',
    className: 'hidden lg:table-cell',
    render: (p) => <Time value={p.submittedAt} />,
  },
];

function Stat({ label, value }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{value}</p>
    </div>
  );
}

function Stats() {
  const { data, error } = useGetPaymentStatsQuery();
  if (error) return null;
  const n = (v) => (data ? v : '…');
  return (
    <section
      aria-label="Payment totals"
      className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6"
    >
      <Stat label="Submitted (all)" value={n(data?.total)} />
      <Stat label="Pending verification" value={n(data?.pending)} />
      <Stat label="Approved" value={n(data?.verified)} />
      <Stat label="Rejected" value={n(data?.rejected)} />
      <Stat label="Submitted today" value={n(data?.submittedToday)} />
      <Stat
        label="Verified amount"
        value={data ? formatMoney(data.verifiedAmount, data.currency) : '…'}
      />
    </section>
  );
}

/** A text filter applied on Enter or when leaving the field (not on every keystroke). */
function TextFilter({ label, value, onApply, type = 'text' }) {
  return (
    <Input
      key={value ?? ''}
      label={label}
      type={type}
      defaultValue={value ?? ''}
      onBlur={(e) => e.target.value.trim() !== (value ?? '') && onApply(e.target.value.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onApply(e.currentTarget.value.trim());
        }
      }}
    />
  );
}

function Payments() {
  const { page, filters, update, hrefFor, clear, hasFilters } = useListParams(FILTERS);
  const { can } = usePermissions();
  // Only staff who may read methods ask for them (a refused call is audited by the API).
  const methods = useListPaymentMethodsQuery(undefined, {
    skip: !can(PERMISSIONS.PAYMENT_METHOD_READ),
  });
  // The search box takes an order number ("ORD-…") or a transaction id.
  const q = filters.q?.trim();
  const isOrder = q && /^ord-/i.test(q);
  const { data, error, isLoading, isFetching, refetch } = useListAdminPaymentsQuery({
    page,
    limit: PAGE_SIZE,
    status: filters.status,
    method: filters.method,
    from: filters.from,
    to: filters.to,
    email: filters.email,
    name: filters.name,
    sort: filters.sort,
    ...(q && (isOrder ? { orderNumber: q } : { transactionId: q })),
  });
  const searching = FILTERS.some((f) => f !== 'sort' && filters[f]);

  return (
    <>
      <AdminPageHeader
        title="Payments"
        description="Manual payments (bKash, Nagad, SSLCommerz-manual) submitted by customers. Compare each one with your receiving account before approving. No payment is processed automatically."
        breadcrumbs={[{ label: 'Dashboard', to: '/admin' }, { label: 'Payments' }]}
      />
      <Stats />
      <AdminCard flush>
        <AdminSearchFilters
          query={filters.q}
          onSearch={(value) => update({ q: value })}
          label="Search payments"
          placeholder="Transaction ID or order number"
          hasFilters={hasFilters}
          onClear={clear}
        >
          <Select
            label="Status"
            value={filters.status}
            onChange={(event) => update({ status: event.target.value })}
          >
            <option value="">All statuses</option>
            {Object.values(PAYMENT_SUBMISSION_STATUSES).map((status) => (
              <option key={status} value={status}>
                {SUBMISSION_STATUS_LABELS[status]}
              </option>
            ))}
          </Select>
          <Select
            label="Method"
            value={filters.method}
            onChange={(event) => update({ method: event.target.value })}
          >
            <option value="">All methods</option>
            {(methods.data ?? [])
              .filter((m) => m.kind !== 'cash_on_delivery')
              .map((m) => (
                <option key={m.code} value={m.code}>
                  {m.displayName}
                </option>
              ))}
          </Select>
          <Input
            label="From"
            type="date"
            value={filters.from}
            max={filters.to || undefined}
            onChange={(event) => update({ from: event.target.value })}
          />
          <Input
            label="To"
            type="date"
            value={filters.to}
            min={filters.from || undefined}
            onChange={(event) => update({ to: event.target.value })}
          />
          <TextFilter
            label="Customer email"
            value={filters.email}
            onApply={(email) => update({ email })}
          />
          <TextFilter
            label="Customer name"
            value={filters.name}
            onApply={(name) => update({ name })}
          />
          <Select
            label="Sort by"
            value={filters.sort || '-submittedAt'}
            onChange={(event) =>
              update({ sort: event.target.value === '-submittedAt' ? '' : event.target.value })
            }
          >
            {Object.entries(SORT_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </AdminSearchFilters>
        {isLoading ? (
          <AdminLoadingState label="Loading payments…" />
        ) : error ? (
          <div className="p-4">
            <AdminErrorState title="Could not load payments" error={error} onRetry={refetch} />
          </div>
        ) : data.items.length === 0 ? (
          <AdminEmptyState
            icon={searching ? 'search' : 'card'}
            title={searching ? 'No payments match these filters' : 'No payments submitted yet'}
            description={
              searching
                ? 'Try a different search or clear the filters.'
                : 'Customers who pay with a manual method submit their transaction details here.'
            }
          />
        ) : (
          <div aria-busy={isFetching || undefined}>
            <AdminTable caption="Payment submissions" columns={columns} rows={data.items} />
            <AdminPagination pagination={data.pagination} hrefFor={hrefFor} noun="payments" />
          </div>
        )}
      </AdminCard>
    </>
  );
}

/** /admin/payments (needs `payment:read`). */
export default function PaymentsPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.PAYMENT_READ}>
      <Payments />
    </PermissionGuard>
  );
}
