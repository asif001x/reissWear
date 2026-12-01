import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ALL_PERMISSIONS, PERMISSIONS } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import ConfirmDialog from '../../../components/ui/ConfirmDialog.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { useDeleteRoleMutation, useGetRoleQuery, useUpdateRoleMutation } from '../api/rolesApi.js';
import AdminCard from '../components/AdminCard.jsx';
import AdminPageHeader from '../components/AdminPageHeader.jsx';
import { Pill } from '../components/AdminStatusBadge.jsx';
import { AdminErrorState, AdminLoadingState } from '../components/AdminStates.jsx';
import DetailList from '../components/DetailList.jsx';
import PermissionGuard from '../components/PermissionGuard.jsx';
import { Time } from '../format.jsx';
import { useNotify } from '../useNotify.js';
import RoleForm from './RoleForm.jsx';
import RolePermissionSelector from './RolePermissionSelector.jsx';
import { applyRoleError, permissionCount } from './roleUtils.js';

const notFound = {
  title: 'Role not found',
  description: 'It may have been deleted.',
  action: (
    <Link to="/admin/roles" className="text-sm font-medium text-brand-700 hover:underline">
      Back to roles
    </Link>
  ),
};

const sameList = (a, b) => a.length === b.length && a.every((p) => b.includes(p));

/** Only the fields that changed (the API ignores nothing: system roles refuse a rename). */
function changesFrom(role, values) {
  const changes = {};
  if (!role.isSystem && values.name !== role.name) changes.name = values.name;
  if ((values.description ?? '') !== (role.description ?? '')) {
    changes.description = values.description ?? '';
  }
  if (!sameList(values.permissions, role.permissions)) changes.permissions = values.permissions;
  return changes;
}

function RoleDetail() {
  const { roleId } = useParams();
  const navigate = useNavigate();
  const notify = useNotify();
  const { can, user } = usePermissions();
  const canManage = can(PERMISSIONS.ROLE_MANAGE);
  const { data: role, error, isLoading, refetch } = useGetRoleQuery(roleId);
  const [updateRole, updateState] = useUpdateRoleMutation();
  const [deleteRole, deleteState] = useDeleteRoleMutation();
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (isLoading) return <AdminLoadingState label="Loading role…" />;
  if (error) {
    return (
      <AdminErrorState
        title="Could not load this role"
        error={error}
        onRetry={refetch}
        notFound={notFound}
      />
    );
  }

  const isSuperAdmin = role.slug === SYSTEM_ROLES.SUPER_ADMIN;
  const isOwnRole = user?.role === role.slug;
  const deleteBlocker = role.isSystem
    ? 'System roles cannot be deleted.'
    : role.staffCount > 0
      ? `This role is assigned to ${role.staffCount} staff member${role.staffCount === 1 ? '' : 's'}. Give them another role first.`
      : null;

  const onSubmit = async (values, setError) => {
    const changes = changesFrom(role, values);
    if (Object.keys(changes).length === 0) {
      setEditing(false);
      return;
    }
    const result = await updateRole({ roleId, ...changes });
    if (!result.error) {
      notify({ message: `Role "${result.data.name}" updated.` });
      setEditing(false);
      return;
    }
    applyRoleError(result.error, setError);
  };

  const onDelete = async () => {
    const result = await deleteRole(roleId);
    if (!result.error) {
      notify({ message: `Role "${role.name}" deleted.` });
      navigate('/admin/roles', { replace: true });
    }
  };

  const formError =
    updateState.error &&
    ![ERROR_CODES.DUPLICATE_RESOURCE, ERROR_CODES.VALIDATION_ERROR].includes(updateState.error.code)
      ? updateState.error
      : null;

  return (
    <>
      <AdminPageHeader
        title={role.name}
        description={role.description || undefined}
        breadcrumbs={[
          { label: 'Dashboard', to: '/admin' },
          { label: 'Roles & permissions', to: '/admin/roles' },
          { label: role.name },
        ]}
        actions={
          canManage &&
          !editing && (
            <>
              {role.editable && (
                <Button variant="secondary" onClick={() => setEditing(true)}>
                  Edit role
                </Button>
              )}
              {role.deletable && (
                <Button
                  variant="danger"
                  disabled={Boolean(deleteBlocker)}
                  onClick={() => setConfirmDelete(true)}
                >
                  Delete
                </Button>
              )}
            </>
          )
        }
      >
        <div className="flex flex-wrap gap-1.5 pt-1">
          {role.isSystem ? <Pill tone="brand">System role</Pill> : <Pill tone="blue">Custom</Pill>}
          {isOwnRole && <Pill>Your role</Pill>}
        </div>
      </AdminPageHeader>

      <div className="space-y-6">
        {isSuperAdmin && (
          <Alert tone="info" title="The Super Admin role cannot be changed">
            It always has every permission, including ones added in the future. It cannot be edited
            or deleted.
          </Alert>
        )}
        {role.isSystem && !isSuperAdmin && canManage && (
          <Alert tone="info">
            This is a system role: it cannot be renamed or deleted, but its description and
            permissions can be edited.
          </Alert>
        )}
        {canManage && role.deletable && deleteBlocker && (
          <p className="text-sm text-slate-600">{deleteBlocker}</p>
        )}
        {isOwnRole && editing && (
          <Alert tone="warning">
            You are editing your own role. Removing a permission also removes it from you.
          </Alert>
        )}

        <AdminCard title="Overview">
          <DetailList
            items={[
              { label: 'Identifier', value: <code className="text-xs">{role.slug}</code> },
              { label: 'Permissions', value: permissionCount(role) },
              { label: 'Staff with this role', value: String(role.staffCount) },
              { label: 'Last updated', value: <Time value={role.updatedAt} /> },
            ]}
          />
        </AdminCard>

        <AdminCard title={editing ? 'Edit role' : 'Permissions'}>
          {editing ? (
            <RoleForm
              defaultValues={{
                name: role.name,
                description: role.description ?? '',
                permissions: role.permissions,
              }}
              original={role.permissions}
              roleSlug={role.slug}
              lockName={role.isSystem}
              submitLabel="Save changes"
              onSubmit={onSubmit}
              onCancel={() => {
                updateState.reset();
                setEditing(false);
              }}
              isLoading={updateState.isLoading}
              formError={formError}
            />
          ) : (
            <RolePermissionSelector
              value={isSuperAdmin ? [...ALL_PERMISSIONS] : role.permissions}
              onChange={() => {}}
              readOnly
            />
          )}
        </AdminCard>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete "${role.name}"?`}
        confirmLabel="Delete role"
        onClose={() => {
          deleteState.reset();
          setConfirmDelete(false);
        }}
        onConfirm={onDelete}
        loading={deleteState.isLoading}
        error={deleteState.error}
      >
        <p>The role is deleted permanently. The audit log keeps a record of it.</p>
      </ConfirmDialog>
    </>
  );
}

/** /admin/roles/:roleId (needs `role:read`; editing needs `role:manage`). */
export default function RoleDetailPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.ROLE_READ}>
      <RoleDetail />
    </PermissionGuard>
  );
}
