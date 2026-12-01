import { useState } from 'react';
import { Link } from 'react-router';
import {
  COURIER_ELIGIBLE_ORDER_STATUSES,
  COURIER_LIMITS,
  COURIER_SUBMISSION_STATUSES,
} from '@shop/shared/constants/courier';
import { ORDER_STATUSES, PAYMENT_STATUSES } from '@shop/shared/constants/commerce';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import Input from '../../../components/ui/Input.jsx';
import Select from '../../../components/ui/Select.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { formatMoney } from '../../../lib/formatMoney.js';
import { ADMIN_ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS } from '../../orders/orderLabels.js';
import { useListAdminOrdersQuery } from '../api/ordersApi.js';
import AdminCard from '../components/AdminCard.jsx';
import AdminPageHeader from '../components/AdminPageHeader.jsx';
import AdminPagination from '../components/AdminPagination.jsx';
import AdminSearchFilters from '../components/AdminSearchFilters.jsx';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../components/AdminStates.jsx';
import AdminTable from '../components/AdminTable.jsx';
import PermissionGuard from '../components/PermissionGuard.jsx';
import { Time } from '../format.jsx';
import { useListParams } from '../useListParams.js';
import BulkCourierBar from './BulkCourierBar.jsx';
import { CourierStatusPill } from './CourierCard.jsx';
import { OrderStatusPill, PaymentStatusPill } from './OrderBadges.jsx';

const PAGE_SIZE = 20;
const FILTERS = ['q', 'status', 'paymentStatus', 'from', 'to', 'sort'];
const SORT_LABELS = {
  '-placedAt': 'Newest first',
  placedAt: 'Oldest first',
  '-grandTotal': 'Highest total',
  grandTotal: 'Lowest total',
};

const columns = [
  {
    key: 'orderNumber',
    header: 'Order',
    render: (o) => (
      <div className="min-w-0">
        <Link
          to={`/admin/orders/${o.id}`}
          className="font-medium text-slate-900 hover:text-brand-700 hover:underline"
        >
          {o.orderNumber}
        </Link>
        <p className="text-xs text-slate-500">
          {o.itemCount} {o.itemCount === 1 ? 'item' : 'items'} · {o.shippingMethod}
        </p>
      </div>
    ),
  },
  {
    key: 'customer',
    header: 'Customer',
    render: (o) => (
      <div className="min-w-0">
        <p className="text-slate-900">{o.customer.name}</p>
        <p className="truncate text-xs text-slate-500">
          {o.customer.isGuest
            ? `Guest · ${o.customer.email ?? o.customer.phone ?? 'no account'}`
            : o.customer.email}
        </p>
      </div>
    ),
  },
  { key: 'status', header: 'Status', render: (o) => <OrderStatusPill status={o.status} /> },
  {
    key: 'courier',
    header: 'Courier',
    className: 'hidden md:table-cell',
    render: (o) => <CourierCell courier={o.courier} />,
  },
  {
    key: 'payment',
    header: 'Payment',
    className: 'hidden md:table-cell',
    render: (o) => <PaymentStatusPill status={o.paymentStatus} />,
  },
  {
    key: 'total',
    header: 'Total',
    render: (o) => <span className="tabular-nums">{formatMoney(o.grandTotal, o.currency)}</span>,
  },
  {
    key: 'placedAt',
    header: 'Placed',
    className: 'hidden lg:table-cell',
    render: (o) => <Time value={o.placedAt} />,
  },
];

const SUBMISSION_LABELS = {
  pending: 'Sending…',
  failed: 'Refused',
  uncertain: 'Check with Steadfast',
};

function CourierCell({ courier }) {
  if (!courier) return <span className="text-slate-400">—</span>;
  if (courier.submissionStatus === COURIER_SUBMISSION_STATUSES.SUBMITTED) {
    return (
      <div className="space-y-0.5">
        <CourierStatusPill status={courier.deliveryStatus ?? 'in_review'} />
        {courier.trackingCode && <p className="text-xs text-slate-500">{courier.trackingCode}</p>}
      </div>
    );
  }
  return (
    <span className="text-xs text-amber-800">
      {SUBMISSION_LABELS[courier.submissionStatus] ?? courier.submissionStatus}
    </span>
  );
}

/** Rows that may be sent to Steadfast (the API checks everything again). */
const selectable = (o) =>
  COURIER_ELIGIBLE_ORDER_STATUSES.includes(o.status) &&
  (!o.courier || o.courier.submissionStatus === COURIER_SUBMISSION_STATUSES.FAILED);

function selectionColumn(rows, selected, setSelected) {
  const eligible = rows.filter(selectable).map((o) => o.id);
  const allOn = eligible.length > 0 && eligible.every((id) => selected.includes(id));
  const toggle = (id) =>
    setSelected((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  return {
    key: 'select',
    header: (
      <input
        type="checkbox"
        aria-label="Select all orders that can be sent to Steadfast"
        checked={allOn}
        disabled={!eligible.length}
        onChange={() =>
          setSelected((list) =>
            allOn
              ? list.filter((id) => !eligible.includes(id))
              : [...new Set([...list, ...eligible])].slice(0, COURIER_LIMITS.ADMIN_BULK_MAX),
          )
        }
      />
    ),
    className: 'w-8',
    render: (o) => (
      <input
        type="checkbox"
        aria-label={`Select ${o.orderNumber}`}
        checked={selected.includes(o.id)}
        disabled={!selectable(o)}
        onChange={() => toggle(o.id)}
      />
    ),
  };
}

function Orders() {
  const { can } = usePermissions();
  const canSend = can(PERMISSIONS.ORDER_UPDATE);
  const [selected, setSelected] = useState([]);
  const { page, filters, update, hrefFor, clear, hasFilters } = useListParams(FILTERS);
  const { data, error, isLoading, isFetching, refetch } = useListAdminOrdersQuery({
    page,
    limit: PAGE_SIZE,
    ...filters,
  });
  const searching = Boolean(
    filters.q || filters.status || filters.paymentStatus || filters.from || filters.to,
  );

  return (
    <>
      <AdminPageHeader
        title="Orders"
        description="Customer orders. Open an order to change its status, cancel it or add notes."
        breadcrumbs={[{ label: 'Dashboard', to: '/admin' }, { label: 'Orders' }]}
      />
      <AdminCard flush>
        <AdminSearchFilters
          query={filters.q}
          onSearch={(q) => update({ q })}
          label="Search orders"
          placeholder="Order number or customer email"
          hasFilters={hasFilters}
          onClear={clear}
        >
          <Select
            label="Status"
            value={filters.status}
            onChange={(event) => update({ status: event.target.value })}
          >
            <option value="">All statuses</option>
            {Object.values(ORDER_STATUSES).map((status) => (
              <option key={status} value={status}>
                {ADMIN_ORDER_STATUS_LABELS[status]}
              </option>
            ))}
          </Select>
          <Select
            label="Payment"
            value={filters.paymentStatus}
            onChange={(event) => update({ paymentStatus: event.target.value })}
          >
            <option value="">All payments</option>
            {Object.values(PAYMENT_STATUSES).map((status) => (
              <option key={status} value={status}>
                {PAYMENT_STATUS_LABELS[status]}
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
          <Select
            label="Sort by"
            value={filters.sort || '-placedAt'}
            onChange={(event) =>
              update({ sort: event.target.value === '-placedAt' ? '' : event.target.value })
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
          <AdminLoadingState label="Loading orders…" />
        ) : error ? (
          <div className="p-4">
            <AdminErrorState title="Could not load orders" error={error} onRetry={refetch} />
          </div>
        ) : data.items.length === 0 ? (
          <AdminEmptyState
            icon={searching ? 'search' : 'bag'}
            title={searching ? 'No orders match these filters' : 'No orders yet'}
            description={
              searching
                ? 'Try a different search or clear the filters.'
                : 'Orders appear here as soon as customers place them.'
            }
          />
        ) : (
          <div aria-busy={isFetching || undefined}>
            {canSend && <BulkCourierBar selected={selected} onClear={() => setSelected([])} />}
            <AdminTable
              caption="Orders"
              columns={
                canSend ? [selectionColumn(data.items, selected, setSelected), ...columns] : columns
              }
              rows={data.items}
            />
            <AdminPagination pagination={data.pagination} hrefFor={hrefFor} noun="orders" />
          </div>
        )}
      </AdminCard>
    </>
  );
}

/** /admin/orders (needs `order:read`). */
export default function OrdersPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.ORDER_READ}>
      <Orders />
    </PermissionGuard>
  );
}
