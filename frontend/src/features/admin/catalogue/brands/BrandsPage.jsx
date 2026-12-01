import { Link } from 'react-router';
import { CATALOGUE_STATUSES } from '@shop/shared/constants/catalogue';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import Icon from '../../../../components/ui/Icon.jsx';
import Select from '../../../../components/ui/Select.jsx';
import { usePermissions } from '../../../../hooks/usePermissions.js';
import { useListBrandsQuery } from '../../api/catalogueApi.js';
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
import { Time } from '../../format.jsx';
import { useListParams } from '../../useListParams.js';
import { CATALOGUE_STATUS_LABELS } from '../catalogueLabels.js';
import { CatalogueStatusBadge } from '../components/CatalogueBadges.jsx';

const PAGE_SIZE = 20;
const FILTERS = ['q', 'status', 'sort'];
const SORT_LABELS = { sortOrder: 'Position', name: 'Name', '-createdAt': 'Newest' };

const columns = [
  {
    key: 'name',
    header: 'Brand',
    render: (b) => (
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-slate-50">
          {b.logo ? (
            <img src={b.logo.url} alt="" className="size-full object-contain" />
          ) : (
            <Icon name="tag" className="size-4 text-slate-400" />
          )}
        </div>
        <div className="min-w-0">
          <Link
            to={`/admin/brands/${b.id}`}
            className="font-medium text-slate-900 hover:text-brand-700 hover:underline"
          >
            {b.name}
          </Link>
          <p className="truncate text-xs text-slate-500">{b.slug}</p>
        </div>
      </div>
    ),
  },
  { key: 'status', header: 'Status', render: (b) => <CatalogueStatusBadge status={b.status} /> },
  { key: 'products', header: 'Products', render: (b) => b.productCount },
  {
    key: 'website',
    header: 'Website',
    className: 'hidden md:table-cell',
    render: (b) =>
      b.website ? (
        <a
          href={b.website}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="text-brand-700 hover:underline"
        >
          {new URL(b.website).hostname}
        </a>
      ) : (
        '—'
      ),
  },
  {
    key: 'updatedAt',
    header: 'Updated',
    className: 'hidden lg:table-cell',
    render: (b) => <Time value={b.updatedAt} />,
  },
];

function Brands() {
  const { can } = usePermissions();
  const { page, filters, update, hrefFor, clear, hasFilters } = useListParams(FILTERS);
  const { data, error, isLoading, isFetching, refetch } = useListBrandsQuery({
    page,
    limit: PAGE_SIZE,
    ...filters,
  });
  const searching = Boolean(filters.q || filters.status);

  return (
    <>
      <AdminPageHeader
        title="Brands"
        description="Brands that products can be assigned to."
        breadcrumbs={[{ label: 'Dashboard', to: '/admin' }, { label: 'Brands' }]}
        actions={
          can(PERMISSIONS.BRAND_CREATE) && (
            <Link
              to="/admin/brands/new"
              className="inline-flex h-10 items-center gap-2 rounded-md bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700"
            >
              <Icon name="plus" className="size-4" />
              New brand
            </Link>
          )
        }
      />
      <AdminCard flush>
        <AdminSearchFilters
          query={filters.q}
          onSearch={(q) => update({ q })}
          placeholder="Name or slug"
          hasFilters={hasFilters}
          onClear={clear}
        >
          <Select
            label="Status"
            value={filters.status}
            onChange={(event) => update({ status: event.target.value })}
          >
            <option value="">All statuses</option>
            {Object.values(CATALOGUE_STATUSES).map((status) => (
              <option key={status} value={status}>
                {CATALOGUE_STATUS_LABELS[status]}
              </option>
            ))}
          </Select>
          <Select
            label="Sort by"
            value={filters.sort || 'sortOrder'}
            onChange={(event) =>
              update({ sort: event.target.value === 'sortOrder' ? '' : event.target.value })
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
          <AdminLoadingState label="Loading brands…" />
        ) : error ? (
          <div className="p-4">
            <AdminErrorState title="Could not load brands" error={error} onRetry={refetch} />
          </div>
        ) : data.items.length === 0 ? (
          <AdminEmptyState
            icon={searching ? 'search' : 'tag'}
            title={searching ? 'No brands match these filters' : 'No brands yet'}
            description={searching ? 'Try a different search or clear the filters.' : undefined}
          />
        ) : (
          <div aria-busy={isFetching || undefined}>
            <AdminTable caption="Brands" columns={columns} rows={data.items} />
            <AdminPagination pagination={data.pagination} hrefFor={hrefFor} noun="brands" />
          </div>
        )}
      </AdminCard>
    </>
  );
}

/** /admin/brands (needs `brand:read`). */
export default function BrandsPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.BRAND_READ}>
      <Brands />
    </PermissionGuard>
  );
}
