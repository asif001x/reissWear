import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { STAFF_STATUSES } from '@shop/shared/schemas/staff';
import Button from '../../../components/ui/Button.jsx';
import Icon from '../../../components/ui/Icon.jsx';
import Select from '../../../components/ui/Select.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { useListRolesQuery } from '../api/rolesApi.js';
import { useListStaffQuery } from '../api/staffApi.js';
import AdminCard from '../components/AdminCard.jsx';
import AdminPageHeader from '../components/AdminPageHeader.jsx';
import AdminPagination from '../components/AdminPagination.jsx';
import { Pill, RoleBadge, StaffStatusBadge } from '../components/AdminStatusBadge.jsx';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../components/AdminStates.jsx';
import AdminTable from '../components/AdminTable.jsx';
import PermissionGuard from '../components/PermissionGuard.jsx';
import { Time } from '../format.jsx';
import { STAFF_STATUS_LABELS } from '../labels.js';
import InviteStaffDialog from './InviteStaffDialog.jsx';

const PAGE_SIZE = 20;
const FILTERS = ['q', 'status', 'roleId'];

const columns = [
  {
    key: 'name',
    header: 'Name',
    render: (staff) => (
      <div className="min-w-0">
        <Link
          to={`/admin/staff/${staff.id}`}
          className="font-medium text-slate-900 hover:text-brand-700 hover:underline"
        >
          {staff.name}
        </Link>
        <p className="truncate text-xs text-slate-500">{staff.email}</p>
      </div>
    ),
  },
  {
    key: 'role',
    header: 'Role',
    render: (staff) => <RoleBadge name={staff.role?.name} slug={staff.role?.slug} />,
  },
  {
    key: 'status',
    header: 'Status',
    render: (staff) => (
      <div className="flex flex-wrap gap-1">
        <StaffStatusBadge status={staff.status} />
        {staff.invitation?.expired && <Pill tone="red">Link expired</Pill>}
      </div>
    ),
  },
  {
    key: 'lastLoginAt',
    header: 'Last sign-in',
    className: 'hidden md:table-cell',
    render: (staff) => (staff.lastLoginAt ? <Time value={staff.lastLoginAt} /> : 'Never'),
  },
  {
    key: 'createdAt',
    header: 'Added',
    className: 'hidden lg:table-cell',
    render: (staff) => <Time value={staff.createdAt} />,
  },
];

function StaffList() {
  const { can } = usePermissions();
  const [params, setParams] = useSearchParams();
  const [inviteOpen, setInviteOpen] = useState(false);
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const filters = Object.fromEntries(FILTERS.map((key) => [key, params.get(key) ?? '']));
  const [search, setSearch] = useState(filters.q);

  const canReadRoles = can(PERMISSIONS.ROLE_READ);
  const roles = useListRolesQuery(undefined, { skip: !canReadRoles });
  const { data, error, isLoading, isFetching, refetch } = useListStaffQuery({
    page,
    limit: PAGE_SIZE,
    ...filters,
  });

  const update = (changes) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    next.delete('page'); // new filters start at the first page
    setParams(next);
  };
  const hrefFor = (target) => {
    const next = new URLSearchParams(params);
    next.set('page', String(target));
    return `?${next}`;
  };
  const hasFilters = FILTERS.some((key) => filters[key]);

  return (
    <>
      <AdminPageHeader
        title="Staff"
        description="Everyone who can sign in to the admin, and pending invitations."
        breadcrumbs={[{ label: 'Dashboard', to: '/admin' }, { label: 'Staff' }]}
        actions={
          <Button onClick={() => setInviteOpen(true)}>
            <Icon name="plus" className="size-4" />
            Invite staff
          </Button>
        }
      />

      <AdminCard flush>
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-end">
          <form
            role="search"
            className="flex flex-1 items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              update({ q: search.trim() });
            }}
          >
            <div className="flex-1 space-y-1">
              <label htmlFor="staff-search" className="block text-sm font-medium text-slate-700">
                Search
              </label>
              <input
                id="staff-search"
                type="search"
                value={search}
                maxLength={100}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Name or email"
                className="block h-10 w-full rounded-md border border-slate-300 px-3 text-sm focus:border-brand-600 focus:ring-1 focus:ring-brand-600 focus:outline-none"
              />
            </div>
            <Button type="submit" variant="secondary">
              Search
            </Button>
          </form>
          <div className="grid grid-cols-2 gap-2 lg:w-96">
            <Select
              label="Status"
              value={filters.status}
              onChange={(event) => update({ status: event.target.value })}
            >
              <option value="">All statuses</option>
              {Object.values(STAFF_STATUSES).map((status) => (
                <option key={status} value={status}>
                  {STAFF_STATUS_LABELS[status]}
                </option>
              ))}
            </Select>
            <Select
              label="Role"
              value={filters.roleId}
              disabled={!canReadRoles || !roles.data}
              onChange={(event) => update({ roleId: event.target.value })}
            >
              <option value="">All roles</option>
              {(roles.data?.items ?? []).map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </Select>
          </div>
          {hasFilters && (
            <Button
              variant="ghost"
              onClick={() => {
                setSearch('');
                setParams(new URLSearchParams());
              }}
            >
              Clear filters
            </Button>
          )}
        </div>

        {isLoading ? (
          <AdminLoadingState label="Loading staff…" />
        ) : error ? (
          <div className="p-4">
            <AdminErrorState title="Could not load staff" error={error} onRetry={refetch} />
          </div>
        ) : data.items.length === 0 ? (
          hasFilters ? (
            <AdminEmptyState
              icon="search"
              title="No staff match these filters"
              description="Try a different search or clear the filters."
            />
          ) : (
            <AdminEmptyState
              icon="users"
              title="No staff yet"
              description="Invite a colleague to give them access to the admin."
            />
          )
        ) : (
          <div aria-busy={isFetching || undefined}>
            <AdminTable caption="Staff members" columns={columns} rows={data.items} />
            <AdminPagination pagination={data.pagination} hrefFor={hrefFor} noun="staff" />
          </div>
        )}
      </AdminCard>

      <InviteStaffDialog
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        roles={roles.data?.items ?? []}
        rolesUnavailable={!canReadRoles || Boolean(roles.error)}
      />
    </>
  );
}

/** /admin/staff (needs `staff:manage`). Filters and page live in the URL. */
export default function StaffListPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.STAFF_MANAGE}>
      <StaffList />
    </PermissionGuard>
  );
}
