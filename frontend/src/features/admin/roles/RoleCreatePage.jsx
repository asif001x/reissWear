import { useNavigate } from 'react-router';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { useCreateRoleMutation } from '../api/rolesApi.js';
import AdminCard from '../components/AdminCard.jsx';
import AdminPageHeader from '../components/AdminPageHeader.jsx';
import PermissionGuard from '../components/PermissionGuard.jsx';
import { useNotify } from '../useNotify.js';
import RoleForm from './RoleForm.jsx';
import { applyRoleError } from './roleUtils.js';

function RoleCreate() {
  const navigate = useNavigate();
  const notify = useNotify();
  const [createRole, { isLoading, error }] = useCreateRoleMutation();

  const onSubmit = async (values, setError) => {
    const result = await createRole(values);
    if (!result.error) {
      notify({ message: `Role "${result.data.name}" created.` });
      navigate(`/admin/roles/${result.data.id}`, { replace: true });
      return;
    }
    applyRoleError(result.error, setError);
  };

  // Field-level errors are shown next to their fields; the rest above the form.
  const formError =
    error && !['DUPLICATE_RESOURCE', 'VALIDATION_ERROR'].includes(error.code) ? error : null;

  return (
    <>
      <AdminPageHeader
        title="New role"
        description="Choose a name and the permissions staff with this role should have."
        breadcrumbs={[
          { label: 'Dashboard', to: '/admin' },
          { label: 'Roles & permissions', to: '/admin/roles' },
          { label: 'New role' },
        ]}
      />
      <AdminCard>
        <RoleForm
          submitLabel="Create role"
          onSubmit={onSubmit}
          onCancel={() => navigate('/admin/roles')}
          isLoading={isLoading}
          formError={formError}
        />
      </AdminCard>
    </>
  );
}

/** /admin/roles/new (needs `role:manage`). */
export default function RoleCreatePage() {
  return (
    <PermissionGuard permission={[PERMISSIONS.ROLE_READ, PERMISSIONS.ROLE_MANAGE]}>
      <RoleCreate />
    </PermissionGuard>
  );
}
