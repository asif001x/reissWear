import { Link } from 'react-router';
import { CATALOGUE_STATUSES } from '@shop/shared/constants/catalogue';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import Icon from '../../../../components/ui/Icon.jsx';
import Select from '../../../../components/ui/Select.jsx';
import { usePermissions } from '../../../../hooks/usePermissions.js';
import { cn } from '../../../../lib/cn.js';
import {
  useGetCategoryTreeQuery,
  useListCategoriesQuery,
  useReorderCategoriesMutation,
} from '../../api/catalogueApi.js';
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
import { useNotify } from '../../useNotify.js';
import { CATALOGUE_STATUS_LABELS } from '../catalogueLabels.js';
import { CatalogueStatusBadge } from '../components/CatalogueBadges.jsx';
import CategoryTree from './CategoryTree.jsx';

const PAGE_SIZE = 20;
const FILTERS = ['q', 'status'];

const columns = [
  {
    key: 'name',
    header: 'Name',
    render: (c) => (
      <div className="min-w-0">
        <Link
          to={`/admin/categories/${c.id}`}
          className="font-medium text-slate-900 hover:text-brand-700 hover:underline"
        >
          {c.name}
        </Link>
        <p className="truncate text-xs text-slate-500">
          {c.ancestors.length ? c.ancestors.map((a) => a.name).join(' › ') : 'Top level'}
        </p>
      </div>
    ),
  },
  { key: 'status', header: 'Status', render: (c) => <CatalogueStatusBadge status={c.status} /> },
  { key: 'products', header: 'Products', render: (c) => c.productCount },
  {
    key: 'children',
    header: 'Subcategories',
    className: 'hidden sm:table-cell',
    render: (c) => c.childCount,
  },
  {
    key: 'updatedAt',
    header: 'Updated',
    className: 'hidden lg:table-cell',
    render: (c) => <Time value={c.updatedAt} />,
  },
];

function HierarchyView() {
  const { can } = usePermissions();
  const notify = useNotify();
  const { data, error, isLoading, refetch } = useGetCategoryTreeQuery();
  const [reorder, { isLoading: saving }] = useReorderCategoriesMutation();

  if (isLoading) return <AdminLoadingState label="Loading categories…" />;
  if (error) {
    return (
      <div className="p-4">
        <AdminErrorState title="Could not load categories" error={error} onRetry={refetch} />
      </div>
    );
  }
  if (!data.tree.length) {
    return (
      <AdminEmptyState
        icon="folder"
        title="No categories yet"
        description="Categories organise products in the shop's navigation and filters."
      />
    );
  }
  return (
    <CategoryTree
      tree={data.tree}
      canReorder={can(PERMISSIONS.CATEGORY_UPDATE)}
      busy={saving}
      onReorder={async (parentId, categoryIds) => {
        try {
          await reorder({ parentId, categoryIds }).unwrap();
          notify({ message: 'Order saved.' });
        } catch (err) {
          notify({ tone: 'error', message: err.message });
        }
      }}
    />
  );
}

function ListView() {
  const { page, filters, update, hrefFor, clear, hasFilters } = useListParams(FILTERS);
  const { data, error, isLoading, isFetching, refetch } = useListCategoriesQuery({
    page,
    limit: PAGE_SIZE,
    ...filters,
  });
  return (
    <>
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
      </AdminSearchFilters>
      {isLoading ? (
        <AdminLoadingState label="Loading categories…" />
      ) : error ? (
        <div className="p-4">
          <AdminErrorState title="Could not load categories" error={error} onRetry={refetch} />
        </div>
      ) : data.items.length === 0 ? (
        <AdminEmptyState
          icon={hasFilters ? 'search' : 'folder'}
          title={hasFilters ? 'No categories match these filters' : 'No categories yet'}
          description={hasFilters ? 'Try a different search or clear the filters.' : undefined}
        />
      ) : (
        <div aria-busy={isFetching || undefined}>
          <AdminTable caption="Categories" columns={columns} rows={data.items} />
          <AdminPagination pagination={data.pagination} hrefFor={hrefFor} noun="categories" />
        </div>
      )}
    </>
  );
}

function Categories() {
  const { can } = usePermissions();
  const { params, update } = useListParams(['view']);
  const view = params.get('view') === 'list' ? 'list' : 'tree';
  const tab = (value, label) => (
    <button
      type="button"
      aria-pressed={view === value}
      onClick={() => update({ view: value === 'tree' ? '' : value })}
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
        title="Categories"
        description="The category tree used for navigation and product filters (up to three levels)."
        breadcrumbs={[{ label: 'Dashboard', to: '/admin' }, { label: 'Categories' }]}
        actions={
          can(PERMISSIONS.CATEGORY_CREATE) && (
            <Link
              to="/admin/categories/new"
              className="inline-flex h-10 items-center gap-2 rounded-md bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700"
            >
              <Icon name="plus" className="size-4" />
              New category
            </Link>
          )
        }
      />
      <AdminCard flush>
        <div className="flex gap-1 border-b border-slate-200 p-2" role="group" aria-label="View">
          {tab('tree', 'Hierarchy')}
          {tab('list', 'List')}
        </div>
        {view === 'tree' ? <HierarchyView /> : <ListView />}
      </AdminCard>
    </>
  );
}

/** /admin/categories (needs `category:read`). */
export default function CategoriesPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.CATEGORY_READ}>
      <Categories />
    </PermissionGuard>
  );
}
