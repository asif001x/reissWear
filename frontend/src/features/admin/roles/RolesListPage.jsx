import { Link } from 'react-router';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import Icon from '../../../components/ui/Icon.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { useListRolesQuery } from '../api/rolesApi.js';
import AdminCard from '../components/AdminCard.jsx';
import AdminPageHeader from '../components/AdminPageHeader.jsx';
import { Pill } from '../components/AdminStatusBadge.jsx';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../components/AdminStates.jsx';
import AdminTable from '../components/AdminTable.jsx';
import PermissionGuard from '../components/PermissionGuard.jsx';
import { permissionCount } from './roleUtils.js';

const columns = [
  {
    key: 'name',
    header: 'Role',
    render: (role) => (
      <div className="min-w-0">
        <Link
          to={`/admin/roles/${role.id}`}
          className="font-medium text-slate-900 hover:text-brand-700 hover:underline"
        >
          {role.name}
        </Link>
        {role.description && (
          <p className="max-w-md truncate text-xs text-slate-500">{role.description}</p>
        )}
      </div>
    ),
  },
  {
    key: 'type',
    header: 'Type',
    render: (role) =>
      role.isSystem ? <Pill tone="brand">System</Pill> : <Pill tone="blue">Custom</Pill>,
  },
  { key: 'permissions', header: 'Permissions', render: permissionCount },
  {
    key: 'staff',
    header: 'Staff',
    className: 'hidden sm:table-cell',
    render: (role) => role.staffCount,
  },
];

function RolesList() {
  const { can } = usePermissions();
  const { data, error, isLoading, refetch } = useListRolesQuery();
  const total = data?.pagination?.total ?? 0;

  return (
    <>
      <AdminPageHeader
        title="Roles & permissions"
        description="A role is a named set of permissions. Staff get exactly the permissions of their role."
        breadcrumbs={[{ label: 'Dashboard', to: '/admin' }, { label: 'Roles & permissions' }]}
        actions={
          can(PERMISSIONS.ROLE_MANAGE) && (
            <Link
              to="/admin/roles/new"
              className="inline-flex h-10 items-center gap-2 rounded-md bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700"
            >
              <Icon name="plus" className="size-4" />
              New role
            </Link>
          )
        }
      />
      <AdminCard flush>
        {isLoading ? (
          <AdminLoadingState label="Loading roles…" />
        ) : error ? (
          <div className="p-4">
            <AdminErrorState title="Could not load roles" error={error} onRetry={refetch} />
          </div>
        ) : data.items.length === 0 ? (
          <AdminEmptyState
            icon="key"
            title="No roles yet"
            description="System roles are created by the seed script (npm run seed -w backend)."
          />
        ) : (
          <>
            <AdminTable caption="Roles" columns={columns} rows={data.items} />
            {total > data.items.length && (
              <p className="border-t border-slate-200 px-4 py-3 text-sm text-slate-600">
                Showing the first {data.items.length} of {total} roles.
              </p>
            )}
          </>
        )}
      </AdminCard>
    </>
  );
}

/** /admin/roles (needs `role:read`). */
export default function RolesListPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.ROLE_READ}>
      <RolesList />
    </PermissionGuard>
  );
}
