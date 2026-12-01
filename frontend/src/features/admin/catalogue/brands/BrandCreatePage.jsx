import { useState } from 'react';
import { useNavigate } from 'react-router';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { applyServerErrors } from '../../../../lib/formErrors.js';
import { useCreateBrandMutation } from '../../api/catalogueApi.js';
import AdminCard from '../../components/AdminCard.jsx';
import AdminPageHeader from '../../components/AdminPageHeader.jsx';
import PermissionGuard from '../../components/PermissionGuard.jsx';
import { useNotify } from '../../useNotify.js';
import BrandForm from './BrandForm.jsx';
import { BRAND_FIELDS } from './brandValues.js';

function BrandCreate() {
  const navigate = useNavigate();
  const notify = useNotify();
  const [createBrand, { isLoading }] = useCreateBrandMutation();
  const [formError, setFormError] = useState(null);

  const onSubmit = async (body, setError) => {
    setFormError(null);
    const result = await createBrand(body);
    if (!result.error) {
      notify({ message: `Brand "${result.data.name}" created.` });
      navigate(`/admin/brands/${result.data.id}`, { replace: true });
      return;
    }
    if (!applyServerErrors(result.error, setError, BRAND_FIELDS)) setFormError(result.error);
  };

  return (
    <>
      <AdminPageHeader
        title="New brand"
        breadcrumbs={[
          { label: 'Dashboard', to: '/admin' },
          { label: 'Brands', to: '/admin/brands' },
          { label: 'New brand' },
        ]}
      />
      <AdminCard>
        <BrandForm
          submitLabel="Create brand"
          onSubmit={onSubmit}
          onCancel={() => navigate('/admin/brands')}
          isLoading={isLoading}
          formError={formError}
        />
      </AdminCard>
    </>
  );
}

/** /admin/brands/new (needs `brand:create`). */
export default function BrandCreatePage() {
  return (
    <PermissionGuard permission={[PERMISSIONS.BRAND_READ, PERMISSIONS.BRAND_CREATE]}>
      <BrandCreate />
    </PermissionGuard>
  );
}
