import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { applyServerErrors } from '../../../../lib/formErrors.js';
import { useCreateCategoryMutation } from '../../api/catalogueApi.js';
import AdminCard from '../../components/AdminCard.jsx';
import AdminPageHeader from '../../components/AdminPageHeader.jsx';
import PermissionGuard from '../../components/PermissionGuard.jsx';
import { useNotify } from '../../useNotify.js';
import CategoryForm from './CategoryForm.jsx';
import { CATEGORY_FIELDS } from './categoryValues.js';

function CategoryCreate() {
  const navigate = useNavigate();
  const notify = useNotify();
  const [params] = useSearchParams();
  const [createCategory, { isLoading }] = useCreateCategoryMutation();
  const [formError, setFormError] = useState(null);

  const onSubmit = async (body, setError) => {
    setFormError(null);
    const result = await createCategory(body);
    if (!result.error) {
      notify({ message: `Category "${result.data.name}" created.` });
      navigate(`/admin/categories/${result.data.id}`, { replace: true });
      return;
    }
    if (!applyServerErrors(result.error, setError, CATEGORY_FIELDS)) setFormError(result.error);
  };

  return (
    <>
      <AdminPageHeader
        title="New category"
        breadcrumbs={[
          { label: 'Dashboard', to: '/admin' },
          { label: 'Categories', to: '/admin/categories' },
          { label: 'New category' },
        ]}
      />
      <AdminCard>
        <CategoryForm
          defaultParentId={params.get('parentId') ?? ''}
          submitLabel="Create category"
          onSubmit={onSubmit}
          onCancel={() => navigate('/admin/categories')}
          isLoading={isLoading}
          formError={formError}
        />
      </AdminCard>
    </>
  );
}

/** /admin/categories/new[?parentId=] (needs `category:create`). */
export default function CategoryCreatePage() {
  return (
    <PermissionGuard permission={[PERMISSIONS.CATEGORY_READ, PERMISSIONS.CATEGORY_CREATE]}>
      <CategoryCreate />
    </PermissionGuard>
  );
}
