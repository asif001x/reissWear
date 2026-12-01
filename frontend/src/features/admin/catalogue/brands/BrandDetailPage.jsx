import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import Button from '../../../../components/ui/Button.jsx';
import ConfirmDialog from '../../../../components/ui/ConfirmDialog.jsx';
import { usePermissions } from '../../../../hooks/usePermissions.js';
import { applyServerErrors } from '../../../../lib/formErrors.js';
import {
  useDeleteBrandMutation,
  useGetAdminBrandQuery,
  useUpdateBrandMutation,
} from '../../api/catalogueApi.js';
import AdminCard from '../../components/AdminCard.jsx';
import AdminPageHeader from '../../components/AdminPageHeader.jsx';
import { AdminErrorState, AdminLoadingState } from '../../components/AdminStates.jsx';
import DetailList from '../../components/DetailList.jsx';
import PermissionGuard from '../../components/PermissionGuard.jsx';
import { Time } from '../../format.jsx';
import { useNotify } from '../../useNotify.js';
import { CatalogueStatusBadge } from '../components/CatalogueBadges.jsx';
import { changedFields } from '../forms.js';
import BrandForm from './BrandForm.jsx';
import { BRAND_FIELDS, brandBodyOf, brandDeleteBlocker } from './brandValues.js';

const notFound = {
  title: 'Brand not found',
  description: 'It may have been deleted.',
  action: (
    <Link to="/admin/brands" className="text-sm font-medium text-brand-700 hover:underline">
      Back to brands
    </Link>
  ),
};

function BrandDetail() {
  const { brandId } = useParams();
  const navigate = useNavigate();
  const notify = useNotify();
  const { can } = usePermissions();
  const { data: brand, error, isLoading, refetch } = useGetAdminBrandQuery(brandId);
  const [updateBrand, updateState] = useUpdateBrandMutation();
  const [deleteBrand, deleteState] = useDeleteBrandMutation();
  const [formError, setFormError] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (isLoading) return <AdminLoadingState label="Loading brand…" />;
  if (error) {
    return (
      <AdminErrorState
        title="Could not load this brand"
        error={error}
        onRetry={refetch}
        notFound={notFound}
      />
    );
  }

  const canUpdate = can(PERMISSIONS.BRAND_UPDATE);
  const deleteBlocker = brandDeleteBlocker(brand);

  const onSubmit = async (body, setError) => {
    setFormError(null);
    const changes = changedFields(body, brandBodyOf(brand));
    if (Object.keys(changes).length === 0) {
      notify({ tone: 'info', message: 'Nothing to save: no changes.' });
      return;
    }
    const result = await updateBrand({ brandId, ...changes });
    if (!result.error) {
      notify({ message: 'Brand saved.' });
      return;
    }
    if (!applyServerErrors(result.error, setError, BRAND_FIELDS)) setFormError(result.error);
  };

  const onDelete = async () => {
    const result = await deleteBrand(brandId);
    if (!result.error) {
      setConfirmDelete(false);
      notify({ message: `Brand "${brand.name}" deleted.` });
      navigate('/admin/brands', { replace: true });
    }
  };

  return (
    <>
      <AdminPageHeader
        title={brand.name}
        breadcrumbs={[
          { label: 'Dashboard', to: '/admin' },
          { label: 'Brands', to: '/admin/brands' },
          { label: brand.name },
        ]}
        actions={
          can(PERMISSIONS.BRAND_DELETE) && (
            <Button variant="danger" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          )
        }
      >
        <CatalogueStatusBadge status={brand.status} />
      </AdminPageHeader>

      <div className="grid gap-6 lg:grid-cols-3">
        <AdminCard
          title={canUpdate ? 'Edit brand' : 'Brand'}
          description={canUpdate ? undefined : 'Your role can view brands but not change them.'}
          className="lg:col-span-2"
        >
          <BrandForm
            key={brand.updatedAt}
            brand={brand}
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
                    to={`/admin/products?brandId=${brand.id}`}
                    className="text-brand-700 hover:underline"
                  >
                    {brand.productCount}
                  </Link>
                ) : (
                  String(brand.productCount)
                ),
              },
              { label: 'Slug', value: <code className="text-xs">{brand.slug}</code> },
              { label: 'Created', value: <Time value={brand.createdAt} /> },
              { label: 'Updated', value: <Time value={brand.updatedAt} /> },
            ]}
          />
          {can(PERMISSIONS.AUDIT_READ) && (
            <Link
              to={`/admin/audit-logs?targetType=brand&targetId=${brand.id}`}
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
        title={deleteBlocker ? 'This brand cannot be deleted' : `Delete "${brand.name}"?`}
        confirmLabel={deleteBlocker ? 'OK' : 'Delete brand'}
        tone={deleteBlocker ? 'primary' : 'danger'}
        loading={deleteState.isLoading}
        error={deleteState.error}
      >
        <p>{deleteBlocker ?? 'The brand is removed permanently. This cannot be undone.'}</p>
      </ConfirmDialog>
    </>
  );
}

/** /admin/brands/:brandId (needs `brand:read`; editing `brand:update`). */
export default function BrandDetailPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.BRAND_READ}>
      <BrandDetail />
    </PermissionGuard>
  );
}
