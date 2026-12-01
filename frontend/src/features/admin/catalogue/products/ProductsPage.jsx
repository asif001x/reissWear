import { Link } from 'react-router';
import { PRODUCT_STATUSES, PRODUCT_TYPES } from '@shop/shared/constants/catalogue';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { PRODUCT_SORTS, STOCK_FILTERS } from '@shop/shared/schemas/catalogue';
import Icon from '../../../../components/ui/Icon.jsx';
import Select from '../../../../components/ui/Select.jsx';
import { usePermissions } from '../../../../hooks/usePermissions.js';
import { useListAdminProductsQuery } from '../../api/productsApi.js';
import AdminCard from '../../components/AdminCard.jsx';
import AdminPageHeader from '../../components/AdminPageHeader.jsx';
import AdminPagination from '../../components/AdminPagination.jsx';
import AdminSearchFilters from '../../components/AdminSearchFilters.jsx';
import { Pill } from '../../components/AdminStatusBadge.jsx';
import {
  AdminEmptyState,
  AdminErrorState,
  AdminLoadingState,
} from '../../components/AdminStates.jsx';
import AdminTable from '../../components/AdminTable.jsx';
import PermissionGuard from '../../components/PermissionGuard.jsx';
import { Time } from '../../format.jsx';
import { useListParams } from '../../useListParams.js';
import {
  PRODUCT_STATUS_LABELS,
  PRODUCT_TYPE_LABELS,
  STOCK_FILTER_LABELS,
} from '../catalogueLabels.js';
import BrandSelect from '../components/BrandSelect.jsx';
import { ProductStatusBadge } from '../components/CatalogueBadges.jsx';
import CategorySelect from '../components/CategorySelect.jsx';
import { priceRange } from '../money.js';

const PAGE_SIZE = 20;
const FILTERS = ['q', 'status', 'categoryId', 'brandId', 'type', 'stock', 'sort'];
const SORT_LABELS = {
  '-updatedAt': 'Recently updated',
  '-createdAt': 'Newest',
  name: 'Name A–Z',
  '-name': 'Name Z–A',
  minPrice: 'Price, low to high',
  '-minPrice': 'Price, high to low',
};

function StockCell({ product }) {
  if (!product.variantCount) return <span className="text-slate-400">No variants</span>;
  return (
    <div className="space-y-1">
      <span className="tabular-nums">{product.totalStock}</span>
      <div className="flex flex-wrap gap-1">
        {product.stock.out > 0 && <Pill tone="red">{product.stock.out} out</Pill>}
        {product.stock.low > 0 && <Pill tone="amber">{product.stock.low} low</Pill>}
      </div>
    </div>
  );
}

const columns = [
  {
    key: 'name',
    header: 'Product',
    render: (p) => (
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-slate-50">
          {p.image ? (
            <img src={p.image.url} alt="" className="size-full object-cover" />
          ) : (
            <Icon name="image" className="size-4 text-slate-400" />
          )}
        </div>
        <div className="min-w-0">
          <Link
            to={`/admin/products/${p.id}`}
            className="font-medium text-slate-900 hover:text-brand-700 hover:underline"
          >
            {p.name}
          </Link>
          <p className="truncate text-xs text-slate-500">
            {p.skus.length ? p.skus.join(', ') : 'No SKU yet'}
            {p.variantCount > p.skus.length && ` +${p.variantCount - p.skus.length}`}
          </p>
        </div>
      </div>
    ),
  },
  { key: 'status', header: 'Status', render: (p) => <ProductStatusBadge status={p.status} /> },
  {
    key: 'category',
    header: 'Category',
    className: 'hidden md:table-cell',
    render: (p) => p.category?.name ?? <span className="text-slate-400">None</span>,
  },
  {
    key: 'price',
    header: 'Price',
    className: 'whitespace-nowrap',
    render: (p) => priceRange(p.minPrice, p.maxPrice),
  },
  { key: 'stock', header: 'Stock', render: (p) => <StockCell product={p} /> },
  {
    key: 'updatedAt',
    header: 'Updated',
    className: 'hidden lg:table-cell',
    render: (p) => <Time value={p.updatedAt} />,
  },
];

function Products() {
  const { can } = usePermissions();
  const { page, filters, update, hrefFor, clear, hasFilters } = useListParams(FILTERS);
  const { data, error, isLoading, isFetching, refetch } = useListAdminProductsQuery({
    page,
    limit: PAGE_SIZE,
    ...filters,
  });
  const filtering = FILTERS.some((key) => key !== 'sort' && filters[key]);
  const select = (key) => ({
    value: filters[key],
    onChange: (event) => update({ [key]: event.target.value }),
  });

  return (
    <>
      <AdminPageHeader
        title="Products"
        description="Everything in the catalogue. Only active products are shown in the shop."
        breadcrumbs={[{ label: 'Dashboard', to: '/admin' }, { label: 'Products' }]}
        actions={
          can(PERMISSIONS.PRODUCT_CREATE) && (
            <Link
              to="/admin/products/new"
              className="inline-flex h-10 items-center gap-2 rounded-md bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700"
            >
              <Icon name="plus" className="size-4" />
              New product
            </Link>
          )
        }
      />
      <AdminCard flush>
        <AdminSearchFilters
          query={filters.q}
          onSearch={(q) => update({ q })}
          placeholder="Name, slug or exact SKU"
          hasFilters={hasFilters}
          onClear={clear}
        >
          <Select label="Status" {...select('status')}>
            <option value="">All statuses</option>
            {Object.values(PRODUCT_STATUSES).map((status) => (
              <option key={status} value={status}>
                {PRODUCT_STATUS_LABELS[status]}
              </option>
            ))}
          </Select>
          {can(PERMISSIONS.CATEGORY_READ) && (
            <CategorySelect label="Category" noneLabel="All categories" {...select('categoryId')} />
          )}
          {can(PERMISSIONS.BRAND_READ) && (
            <BrandSelect label="Brand" noneLabel="All brands" {...select('brandId')} />
          )}
          <Select label="Stock" {...select('stock')}>
            <option value="">Any stock</option>
            {STOCK_FILTERS.map((value) => (
              <option key={value} value={value}>
                {STOCK_FILTER_LABELS[value]}
              </option>
            ))}
          </Select>
          <Select label="Type" {...select('type')}>
            <option value="">All types</option>
            {Object.values(PRODUCT_TYPES).map((type) => (
              <option key={type} value={type}>
                {PRODUCT_TYPE_LABELS[type]}
              </option>
            ))}
          </Select>
          <Select
            label="Sort by"
            value={filters.sort || '-updatedAt'}
            onChange={(event) =>
              update({ sort: event.target.value === '-updatedAt' ? '' : event.target.value })
            }
          >
            {PRODUCT_SORTS.map((value) => (
              <option key={value} value={value}>
                {SORT_LABELS[value]}
              </option>
            ))}
          </Select>
        </AdminSearchFilters>
        {isLoading ? (
          <AdminLoadingState label="Loading products…" />
        ) : error ? (
          <div className="p-4">
            <AdminErrorState title="Could not load products" error={error} onRetry={refetch} />
          </div>
        ) : data.items.length === 0 ? (
          <AdminEmptyState
            icon={filtering ? 'search' : 'box'}
            title={filtering ? 'No products match these filters' : 'No products yet'}
            description={
              filtering
                ? 'Try a different search or clear the filters.'
                : 'Create a product, add its variants and images, then publish it.'
            }
          />
        ) : (
          <div aria-busy={isFetching || undefined}>
            <AdminTable caption="Products" columns={columns} rows={data.items} />
            <AdminPagination pagination={data.pagination} hrefFor={hrefFor} noun="products" />
          </div>
        )}
      </AdminCard>
    </>
  );
}

/** /admin/products (needs `product:read`). Filters, sort and page live in the URL. */
export default function ProductsPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.PRODUCT_READ}>
      <Products />
    </PermissionGuard>
  );
}
