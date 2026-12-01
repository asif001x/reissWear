import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import Button from '../../../../components/ui/Button.jsx';
import ConfirmDialog from '../../../../components/ui/ConfirmDialog.jsx';
import Icon from '../../../../components/ui/Icon.jsx';
import { usePermissions } from '../../../../hooks/usePermissions.js';
import { applyServerErrors } from '../../../../lib/formErrors.js';
import {
  useDeleteCategoryMutation,
  useGetAdminCategoryQuery,
  useUpdateCategoryMutation,
} from '../../api/catalogueApi.js';
import AdminCard from '../../components/AdminCard.jsx';
import AdminPageHeader from '../../components/AdminPageHeader.jsx';
import { AdminErrorState, AdminLoadingState } from '../../components/AdminStates.jsx';
import DetailList from '../../components/DetailList.jsx';
import PermissionGuard from '../../components/PermissionGuard.jsx';
import { Time } from '../../format.jsx';
import { useNotify } from '../../useNotify.js';
import { MAX_CATEGORY_LEVEL } from '../catalogueLabels.js';
import { CatalogueStatusBadge } from '../components/CatalogueBadges.jsx';
import { changedFields } from '../forms.js';
import CategoryForm from './CategoryForm.jsx';
import {
  CATEGORY_FIELDS,
  categoryDeleteBlocker,
  categoryFormValues,
  toCategoryBody,
} from './categoryValues.js';

const notFound = {
  title: 'Category not found',
  description: 'It may have been deleted.',
  action: (
    <Link to="/admin/categories" className="text-sm font-medium text-brand-700 hover:underline">
      Back to categories
    </Link>
  ),
};

function CategoryDetail() {
  const { categoryId } = useParams();
  const navigate = useNavigate();
  const notify = useNotify();
  const { can } = usePermissions();
  const { data: category, error, isLoading, refetch } = useGetAdminCategoryQuery(categoryId);
  const [updateCategory, updateState] = useUpdateCategoryMutation();
  const [deleteCategory, deleteState] = useDeleteCategoryMutation();
  const [formError, setFormError] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (isLoading) return <AdminLoadingState label="Loading category…" />;
  if (error) {
    return (
      <AdminErrorState
        title="Could not load this category"
        error={error}
        onRetry={refetch}
        notFound={notFound}
      />
    );
  }

  const canUpdate = can(PERMISSIONS.CATEGORY_UPDATE);
  const deleteBlocker = categoryDeleteBlocker(category);

  const onSubmit = async (body, setError) => {
    setFormError(null);
    const changes = changedFields(body, toCategoryBody(categoryFormValues(category)));
    if (Object.keys(changes).length === 0) {
      notify({ tone: 'info', message: 'Nothing to save: no changes.' });
      return;
    }
    const result = await updateCategory({ categoryId, ...changes });
    if (!result.error) {
      notify({ message: 'Category saved.' });
      return;
    }
    if (!applyServerErrors(result.error, setError, CATEGORY_FIELDS)) setFormError(result.error);
  };

  const onDelete = async () => {
    const result = await deleteCategory(categoryId);
    if (!result.error) {
      setConfirmDelete(false);
      notify({ message: `Category "${category.name}" deleted.` });
      navigate('/admin/categories', { replace: true });
    }
  };

  return (
    <>
      <AdminPageHeader
        title={category.name}
        breadcrumbs={[
          { label: 'Dashboard', to: '/admin' },
          { label: 'Categories', to: '/admin/categories' },
          ...category.ancestors.map((a) => ({ label: a.name, to: `/admin/categories/${a.id}` })),
          { label: category.name },
        ]}
        actions={
          <>
            {can(PERMISSIONS.CATEGORY_CREATE) && category.level < MAX_CATEGORY_LEVEL && (
              <Link
                to={`/admin/categories/new?parentId=${category.id}`}
                className="inline-flex h-10 items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-900 hover:bg-slate-50"
              >
                <Icon name="plus" className="size-4" />
                Add subcategory
              </Link>
            )}
            {can(PERMISSIONS.CATEGORY_DELETE) && (
              <Button variant="danger" onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-wrap gap-2">
          <CatalogueStatusBadge status={category.status} />
        </div>
      </AdminPageHeader>

      <div className="grid gap-6 lg:grid-cols-3">
        <AdminCard
          title={canUpdate ? 'Edit category' : 'Category'}
          description={canUpdate ? undefined : 'Your role can view categories but not change them.'}
          className="lg:col-span-2"
        >
          <CategoryForm
            // A fresh form after each save, so it reflects what the API stored.
            key={category.updatedAt}
            category={category}
            submitLabel="Save changes"
            onSubmit={onSubmit}
            isLoading={updateState.isLoading}
            formError={formError}
            readOnly={!canUpdate}
          />
        </AdminCard>
        <AdminCard title="Details">
          <DetailList
            items={[
              {
                label: 'Products',
                value: can(PERMISSIONS.PRODUCT_READ) ? (
                  <Link
                    to={`/admin/products?categoryId=${category.id}`}
                    className="text-brand-700 hover:underline"
                  >
                    {category.productCount}
                  </Link>
                ) : (
                  String(category.productCount)
                ),
              },
              { label: 'Subcategories', value: String(category.childCount) },
              { label: 'Level', value: String(category.level + 1) },
              { label: 'Slug', value: <code className="text-xs">{category.slug}</code> },
              { label: 'Created', value: <Time value={category.createdAt} /> },
              { label: 'Updated', value: <Time value={category.updatedAt} /> },
            ]}
          />
          {can(PERMISSIONS.AUDIT_READ) && (
            <Link
              to={`/admin/audit-logs?targetType=category&targetId=${category.id}`}
              className="mt-4 inline-block text-sm font-medium text-brand-700 hover:underline"
            >
              View activity
            </Link>
          )}
        </AdminCard>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => {
          setConfirmDelete(false);
          deleteState.reset();
        }}
        onConfirm={deleteBlocker ? () => setConfirmDelete(false) : onDelete}
        title={deleteBlocker ? 'This category cannot be deleted' : `Delete "${category.name}"?`}
        confirmLabel={deleteBlocker ? 'OK' : 'Delete category'}
        tone={deleteBlocker ? 'primary' : 'danger'}
        loading={deleteState.isLoading}
        error={deleteState.error}
      >
        <p>{deleteBlocker ?? 'The category is removed permanently. This cannot be undone.'}</p>
      </ConfirmDialog>
    </>
  );
}

/** /admin/categories/:categoryId (needs `category:read`; editing `category:update`). */
export default function CategoryDetailPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.CATEGORY_READ}>
      <CategoryDetail />
    </PermissionGuard>
  );
}
