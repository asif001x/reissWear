import { useState } from 'react';
import { Link } from 'react-router';
import { INVENTORY_REASONS } from '@shop/shared/constants/catalogue';
import Icon from '../../../../components/ui/Icon.jsx';
import Select from '../../../../components/ui/Select.jsx';
import { cn } from '../../../../lib/cn.js';
import { useListMovementsQuery } from '../../api/inventoryApi.js';
import { PageControl } from '../../components/AdminPagination.jsx';
import {
  AdminEmptyState,
  AdminErrorState,
  AdminLoadingState,
} from '../../components/AdminStates.jsx';
import AdminTable from '../../components/AdminTable.jsx';
import { Time } from '../../format.jsx';
import { INVENTORY_REASON_LABELS } from '../catalogueLabels.js';

const PAGE_SIZE = 20;

function Change({ delta }) {
  return (
    <span className={cn('font-medium tabular-nums', delta > 0 ? 'text-green-700' : 'text-red-700')}>
      {delta > 0 ? `+${delta}` : `−${-delta}`}
    </span>
  );
}

/**
 * The stock ledger (GET /admin/inventory/movements), newest first. Scoped to a product (and
 * optionally one variant) when embedded on a product page.
 */
export default function InventoryHistory({ productId, variantId, caption = 'Stock history' }) {
  const [page, setPage] = useState(1);
  const [reason, setReason] = useState('');
  const { data, error, isLoading, isFetching, refetch } = useListMovementsQuery({
    page,
    limit: PAGE_SIZE,
    productId,
    variantId,
    reason,
  });

  const columns = [
    { key: 'date', header: 'Date', render: (m) => <Time value={m.createdAt} /> },
    ...(productId
      ? []
      : [
          {
            key: 'product',
            header: 'Product',
            render: (m) => (
              <Link
                to={`/admin/products/${m.productId}?tab=inventory`}
                className="text-slate-900 hover:text-brand-700 hover:underline"
              >
                {m.productName ?? 'Deleted product'}
              </Link>
            ),
          },
        ]),
    {
      key: 'sku',
      header: 'SKU',
      render: (m) => <span className="font-mono text-xs">{m.sku}</span>,
    },
    { key: 'change', header: 'Change', render: (m) => <Change delta={m.delta} /> },
    {
      key: 'after',
      header: 'Stock after',
      render: (m) => <span className="tabular-nums">{m.stockAfter}</span>,
    },
    {
      key: 'reason',
      header: 'Reason',
      render: (m) => (
        <div className="min-w-0">
          <p>{INVENTORY_REASON_LABELS[m.reason] ?? m.reason}</p>
          {m.note && <p className="max-w-xs truncate text-xs text-slate-500">{m.note}</p>}
        </div>
      ),
    },
    {
      key: 'actor',
      header: 'By',
      className: 'hidden md:table-cell',
      render: (m) =>
        m.actor ? (
          <span className="text-xs">{m.actor.name ?? m.actor.email ?? 'Staff member'}</span>
        ) : (
          <span className="text-xs text-slate-500">System</span>
        ),
    },
  ];

  const pagination = data?.pagination;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-56">
          <Select
            label="Reason"
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All reasons</option>
            {Object.values(INVENTORY_REASONS).map((value) => (
              <option key={value} value={value}>
                {INVENTORY_REASON_LABELS[value]}
              </option>
            ))}
          </Select>
        </div>
      </div>
      {isLoading ? (
        <AdminLoadingState label="Loading stock history…" rows={3} />
      ) : error ? (
        <AdminErrorState title="Could not load the stock history" error={error} onRetry={refetch} />
      ) : data.items.length === 0 ? (
        <AdminEmptyState
          icon="list"
          title={reason ? 'No movements with this reason' : 'No stock movements yet'}
          description="Opening stock and every adjustment appear here."
        />
      ) : (
        <div aria-busy={isFetching || undefined} className="rounded-md border border-slate-200">
          <AdminTable caption={caption} columns={columns} rows={data.items} />
          {pagination && pagination.totalPages > 1 && (
            <nav
              aria-label="Stock history pages"
              className="flex items-center justify-between gap-3 border-t border-slate-200 px-4 py-3"
            >
              <p className="text-sm text-slate-600">
                Page {pagination.page} of {pagination.totalPages}
              </p>
              <div className="flex gap-2">
                <PageControl onClick={page > 1 ? () => setPage(page - 1) : undefined}>
                  <Icon name="chevronLeft" className="size-4" />
                  Newer
                </PageControl>
                <PageControl onClick={pagination.hasNextPage ? () => setPage(page + 1) : undefined}>
                  Older
                  <Icon name="chevronRight" className="size-4" />
                </PageControl>
              </div>
            </nav>
          )}
        </div>
      )}
    </div>
  );
}
