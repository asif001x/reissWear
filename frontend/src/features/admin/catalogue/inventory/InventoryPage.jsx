import { useState } from 'react';
import { Link } from 'react-router';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { STOCK_FILTERS } from '@shop/shared/schemas/catalogue';
import Button from '../../../../components/ui/Button.jsx';
import Icon from '../../../../components/ui/Icon.jsx';
import Select from '../../../../components/ui/Select.jsx';
import { usePermissions } from '../../../../hooks/usePermissions.js';
import { cn } from '../../../../lib/cn.js';
import { useListInventoryQuery } from '../../api/inventoryApi.js';
import AdminCard from '../../components/AdminCard.jsx';
import AdminPageHeader from '../../components/AdminPageHeader.jsx';
import AdminPagination from '../../components/AdminPagination.jsx';
import AdminSearchFilters from '../../components/AdminSearchFilters.jsx';
import {
  AdminEmptyState,
  AdminErrorState,
  AdminLoadingState,
} from '../../components/AdminStates.jsx';
import AdminTable from '../../components/AdminTable.jsx';
import PermissionGuard from '../../components/PermissionGuard.jsx';
import { useListParams } from '../../useListParams.js';
import { STOCK_FILTER_LABELS } from '../catalogueLabels.js';
import BrandSelect from '../components/BrandSelect.jsx';
import { ProductStatusBadge, StockBadge } from '../components/CatalogueBadges.jsx';
import CategorySelect from '../components/CategorySelect.jsx';
import { variantLabel } from '../products/productValues.js';
import InventoryAdjustmentDialog from './InventoryAdjustmentDialog.jsx';
import InventoryHistory from './InventoryHistory.jsx';

const PAGE_SIZE = 25;
const FILTERS = ['q', 'stock', 'categoryId', 'brandId'];

function StockLevels() {
  const { can } = usePermissions();
  const { page, filters, update, hrefFor, clear, hasFilters } = useListParams(FILTERS);
  const [adjusting, setAdjusting] = useState(null);
  const { data, error, isLoading, isFetching, refetch } = useListInventoryQuery({
    page,
    limit: PAGE_SIZE,
    ...filters,
  });
  const select = (key) => ({
    value: filters[key],
    onChange: (event) => update({ [key]: event.target.value }),
  });

  const columns = [
    {
      key: 'product',
      header: 'Product',
      render: (row) => (
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-slate-50">
            {row.image ? (
              <img src={row.image.url} alt="" className="size-full object-cover" />
            ) : (
              <Icon name="image" className="size-4 text-slate-400" />
            )}
          </div>
          <div className="min-w-0">
            {can(PERMISSIONS.PRODUCT_READ) ? (
              <Link
                to={`/admin/products/${row.productId}?tab=inventory`}
                className="font-medium text-slate-900 hover:text-brand-700 hover:underline"
              >
                {row.productName}
              </Link>
            ) : (
              <span className="font-medium text-slate-900">{row.productName}</span>
            )}
            <p className="text-xs text-slate-500">{variantLabel(row)}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'sku',
      header: 'SKU',
      render: (row) => <span className="font-mono text-xs">{row.sku}</span>,
    },
    {
      key: 'stock',
      header: 'Stock',
      render: (row) => (
        <div className="flex items-center gap-2">
          <span className="tabular-nums">{row.stock}</span>
          <StockBadge status={row.stockStatus} />
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Product status',
      className: 'hidden lg:table-cell',
      render: (row) => <ProductStatusBadge status={row.productStatus} />,
    },
    ...(can(PERMISSIONS.INVENTORY_UPDATE)
      ? [
          {
            key: 'actions',
            header: <span className="sr-only">Actions</span>,
            className: 'text-right',
            render: (row) => (
              <Button
                variant="secondary"
                size="sm"
                aria-label={`Adjust stock of ${row.sku}`}
                onClick={() =>
                  setAdjusting({
                    productId: row.productId,
                    variantId: row.variantId,
                    sku: row.sku,
                    label: `${row.productName} · ${variantLabel(row)}`,
                    stock: row.stock,
                  })
                }
              >
                Adjust
              </Button>
            ),
          },
        ]
      : []),
  ];

  return (
    <>
      <AdminSearchFilters
        query={filters.q}
        onSearch={(q) => update({ q })}
        placeholder="Product name or exact SKU"
        hasFilters={hasFilters}
        onClear={clear}
      >
        <Select label="Stock" {...select('stock')}>
          <option value="">Any stock</option>
          {STOCK_FILTERS.map((value) => (
            <option key={value} value={value}>
              {STOCK_FILTER_LABELS[value]}
            </option>
          ))}
        </Select>
        {can(PERMISSIONS.CATEGORY_READ) && (
          <CategorySelect label="Category" noneLabel="All categories" {...select('categoryId')} />
        )}
        {can(PERMISSIONS.BRAND_READ) && (
          <BrandSelect label="Brand" noneLabel="All brands" {...select('brandId')} />
        )}
      </AdminSearchFilters>
      {isLoading ? (
        <AdminLoadingState label="Loading stock levels…" />
      ) : error ? (
        <div className="p-4">
          <AdminErrorState title="Could not load stock levels" error={error} onRetry={refetch} />
        </div>
      ) : data.items.length === 0 ? (
        <AdminEmptyState
          icon={hasFilters ? 'search' : 'layers'}
          title={hasFilters ? 'No variants match these filters' : 'No variants yet'}
          description={
            hasFilters
              ? 'Try a different search or clear the filters.'
              : 'Variants appear here once products have SKUs.'
          }
        />
      ) : (
        <div aria-busy={isFetching || undefined}>
          <AdminTable
            caption="Stock levels"
            columns={columns}
            rows={data.items}
            rowKey={(row) => row.variantId}
          />
          <AdminPagination pagination={data.pagination} hrefFor={hrefFor} noun="variants" />
        </div>
      )}
      {adjusting && (
        <InventoryAdjustmentDialog target={adjusting} onClose={() => setAdjusting(null)} />
      )}
    </>
  );
}

function Inventory() {
  const { params, update } = useListParams(['view']);
  const view = params.get('view') === 'history' ? 'history' : 'levels';
  const tab = (value, label) => (
    <button
      type="button"
      aria-pressed={view === value}
      onClick={() => update({ view: value === 'levels' ? '' : value })}
      className={cn(
        'rounded-md px-3 py-1.5 text-sm font-medium',
        view === value ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100',
      )}
    >
      {label}
    </button>
  );
  return (
    <>
      <AdminPageHeader
        title="Inventory"
        description="Stock per variant, lowest first. Every change is recorded with a reason."
        breadcrumbs={[{ label: 'Dashboard', to: '/admin' }, { label: 'Inventory' }]}
      />
      <AdminCard flush>
        <div className="flex gap-1 border-b border-slate-200 p-2" role="group" aria-label="View">
          {tab('levels', 'Stock levels')}
          {tab('history', 'Stock history')}
        </div>
        {view === 'levels' ? (
          <StockLevels />
        ) : (
          <div className="p-4">
            <InventoryHistory />
          </div>
        )}
      </AdminCard>
    </>
  );
}

/** /admin/inventory[?view=history] (needs `inventory:read`; adjusting `inventory:update`). */
export default function InventoryPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.INVENTORY_READ}>
      <Inventory />
    </PermissionGuard>
  );
}
