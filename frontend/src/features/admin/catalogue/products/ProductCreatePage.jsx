import { useState } from 'react';
import { useNavigate } from 'react-router';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { applyServerErrors } from '../../../../lib/formErrors.js';
import { useCreateProductMutation } from '../../api/productsApi.js';
import AdminCard from '../../components/AdminCard.jsx';
import AdminPageHeader from '../../components/AdminPageHeader.jsx';
import PermissionGuard from '../../components/PermissionGuard.jsx';
import { useNotify } from '../../useNotify.js';
import ProductDetailsForm from './ProductDetailsForm.jsx';
import { PRODUCT_FIELDS } from './productValues.js';

function ProductCreate() {
  const navigate = useNavigate();
  const notify = useNotify();
  const [createProduct, { isLoading }] = useCreateProductMutation();
  const [formError, setFormError] = useState(null);

  const onSubmit = async (body, setError) => {
    setFormError(null);
    const result = await createProduct(body);
    if (!result.error) {
      notify({ message: `Draft "${result.data.name}" created. Add variants and images next.` });
      navigate(`/admin/products/${result.data.id}?tab=variants`, { replace: true });
      return;
    }
    if (!applyServerErrors(result.error, setError, PRODUCT_FIELDS)) setFormError(result.error);
  };

  return (
    <>
      <AdminPageHeader
        title="New product"
        description="Start with the basics. The product is saved as a draft; add variants, stock and images on the next screen, then publish it."
        breadcrumbs={[
          { label: 'Dashboard', to: '/admin' },
          { label: 'Products', to: '/admin/products' },
          { label: 'New product' },
        ]}
      />
      <AdminCard>
        <ProductDetailsForm
          submitLabel="Create draft"
          onSubmit={onSubmit}
          onCancel={() => navigate('/admin/products')}
          isLoading={isLoading}
          formError={formError}
        />
      </AdminCard>
    </>
  );
}

/** /admin/products/new (needs `product:create`). */
export default function ProductCreatePage() {
  return (
    <PermissionGuard permission={[PERMISSIONS.PRODUCT_READ, PERMISSIONS.PRODUCT_CREATE]}>
      <ProductCreate />
    </PermissionGuard>
  );
}
