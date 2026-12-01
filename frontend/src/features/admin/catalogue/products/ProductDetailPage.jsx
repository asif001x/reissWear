import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { PRODUCT_STATUSES, PRODUCT_TYPES } from '@shop/shared/constants/catalogue';
import { usePermissions } from '../../../../hooks/usePermissions.js';
import { applyServerErrors } from '../../../../lib/formErrors.js';
import { useGetAdminProductQuery, useUpdateProductMutation } from '../../api/productsApi.js';
import AdminCard from '../../components/AdminCard.jsx';
import AdminPageHeader from '../../components/AdminPageHeader.jsx';
import { Pill } from '../../components/AdminStatusBadge.jsx';
import { AdminErrorState, AdminLoadingState } from '../../components/AdminStates.jsx';
import AdminTabs from '../../components/AdminTabs.jsx';
import DetailList from '../../components/DetailList.jsx';
import PermissionGuard from '../../components/PermissionGuard.jsx';
import { Time } from '../../format.jsx';
import { useNotify } from '../../useNotify.js';
import { PRODUCT_TYPE_LABELS } from '../catalogueLabels.js';
import { ProductStatusBadge } from '../components/CatalogueBadges.jsx';
import { changedFields } from '../forms.js';
import { priceRange } from '../money.js';
import OptionsEditor from './OptionsEditor.jsx';
import ProductDetailsForm from './ProductDetailsForm.jsx';
import ProductImageGallery from './ProductImageGallery.jsx';
import ProductInventoryTab from './ProductInventoryTab.jsx';
import ProductSeoForm from './ProductSeoForm.jsx';
import ProductStatusActions, { PublishingChecklist } from './ProductStatusActions.jsx';
import { PRODUCT_FIELDS, productBodyOf } from './productValues.js';
import VariantEditor from './VariantEditor.jsx';

const notFound = {
  title: 'Product not found',
  description: 'It may have been deleted.',
  action: (
    <Link to="/admin/products" className="text-sm font-medium text-brand-700 hover:underline">
      Back to products
    </Link>
  ),
};

function DetailsTab({ product, readOnly }) {
  const notify = useNotify();
  const [updateProduct, { isLoading }] = useUpdateProductMutation();
  const [formError, setFormError] = useState(null);
  const onSubmit = async (body, setError) => {
    setFormError(null);
    const changes = changedFields(body, productBodyOf(product));
    if (Object.keys(changes).length === 0) {
      notify({ tone: 'info', message: 'Nothing to save: no changes.' });
      return;
    }
    const result = await updateProduct({ productId: product.id, ...changes });
    if (!result.error) {
      notify({ message: 'Product saved.' });
      return;
    }
    if (!applyServerErrors(result.error, setError, PRODUCT_FIELDS)) setFormError(result.error);
  };
  return (
    <ProductDetailsForm
      key={product.updatedAt}
      product={product}
      submitLabel="Save details"
      onSubmit={onSubmit}
      isLoading={isLoading}
      formError={formError}
      readOnly={readOnly}
      typeLocked={product.variants.length > 0}
    />
  );
}

function VariantsTab({ product, readOnly }) {
  const notify = useNotify();
  const [updateProduct, { isLoading, error, reset }] = useUpdateProductMutation();
  return (
    <div className="space-y-8">
      {product.type === PRODUCT_TYPES.VARIABLE && (
        <section className="space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Options</h3>
            <p className="text-sm text-slate-600">
              Up to three, e.g. Size and Colour. Each variant picks one value of each.
            </p>
          </div>
          <OptionsEditor
            key={product.updatedAt}
            product={product}
            readOnly={readOnly}
            isLoading={isLoading}
            error={error}
            onSave={async (body) => {
              reset();
              const result = await updateProduct({ productId: product.id, ...body });
              if (!result.error) notify({ message: 'Options saved.' });
            }}
          />
        </section>
      )}
      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            {product.type === PRODUCT_TYPES.SIMPLE ? 'SKU and price' : 'Variants'}
          </h3>
          <p className="text-sm text-slate-600">
            Stock changes are recorded as inventory adjustments, never typed over.
          </p>
        </div>
        <VariantEditor product={product} readOnly={readOnly} />
      </section>
    </div>
  );
}

function SeoTab({ product, readOnly }) {
  const notify = useNotify();
  const [updateProduct, { isLoading }] = useUpdateProductMutation();
  return (
    <ProductSeoForm
      key={product.updatedAt}
      product={product}
      readOnly={readOnly}
      isLoading={isLoading}
      onSubmit={async (body) => {
        const changes = changedFields(body, { seo: product.seo });
        if (!Object.keys(changes).length) {
          notify({ tone: 'info', message: 'Nothing to save: no changes.' });
          return;
        }
        const result = await updateProduct({ productId: product.id, ...changes });
        notify(
          result.error
            ? { tone: 'error', message: result.error.message }
            : { message: 'SEO saved.' },
        );
      }}
    />
  );
}

function ProductDetail() {
  const { productId } = useParams();
  const [params, setParams] = useSearchParams();
  const { can } = usePermissions();
  const { data: product, error, isLoading, refetch } = useGetAdminProductQuery(productId);

  if (isLoading) return <AdminLoadingState label="Loading product…" />;
  if (error) {
    return (
      <AdminErrorState
        title="Could not load this product"
        error={error}
        onRetry={refetch}
        notFound={notFound}
      />
    );
  }

  const readOnly = !can(PERMISSIONS.PRODUCT_UPDATE);
  const tab = params.get('tab') ?? 'details';
  const goTo = (id) => setParams(id === 'details' ? {} : { tab: id }, { replace: true });
  const count = (n) => <Pill tone="slate">{n}</Pill>;
  const tabs = [
    { id: 'details', label: 'Details' },
    {
      id: 'variants',
      label: product.type === PRODUCT_TYPES.SIMPLE ? 'Pricing & SKU' : 'Variants & pricing',
      badge: count(product.variants.length),
    },
    { id: 'inventory', label: 'Inventory', badge: count(product.totalStock) },
    { id: 'images', label: 'Images', badge: count(product.images.length) },
    { id: 'seo', label: 'SEO' },
  ];

  return (
    <>
      <AdminPageHeader
        title={product.name}
        breadcrumbs={[
          { label: 'Dashboard', to: '/admin' },
          { label: 'Products', to: '/admin/products' },
          { label: product.name },
        ]}
        actions={<ProductStatusActions product={product} onGoTo={goTo} />}
      >
        <div className="flex flex-wrap items-center gap-2">
          <ProductStatusBadge status={product.status} />
          <Pill tone="blue">{PRODUCT_TYPE_LABELS[product.type]}</Pill>
          {product.isFeatured && <Pill tone="brand">Featured</Pill>}
        </div>
      </AdminPageHeader>

      {product.status !== PRODUCT_STATUSES.ACTIVE && (
        <div className="mb-6">
          <PublishingChecklist issues={product.publishing.issues} onGoTo={goTo} />
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-4">
        <AdminCard className="xl:col-span-3">
          {readOnly && (
            <p className="mb-4 text-sm text-slate-600">
              Your role can view products but not change them.
            </p>
          )}
          <AdminTabs label="Product sections" tabs={tabs} selected={tab} onSelect={goTo}>
            {tab === 'variants' ? (
              <VariantsTab product={product} readOnly={readOnly} />
            ) : tab === 'inventory' ? (
              <ProductInventoryTab product={product} />
            ) : tab === 'images' ? (
              <ProductImageGallery product={product} readOnly={readOnly} />
            ) : tab === 'seo' ? (
              <SeoTab product={product} readOnly={readOnly} />
            ) : (
              <DetailsTab product={product} readOnly={readOnly} />
            )}
          </AdminTabs>
        </AdminCard>
        <AdminCard title="Summary">
          <DetailList
            items={[
              { label: 'Price', value: priceRange(product.minPrice, product.maxPrice) },
              { label: 'Stock', value: String(product.totalStock) },
              // Orders that are not cancelled (the shop's "Best selling" order).
              { label: 'Units sold', value: String(product.soldCount ?? 0) },
              { label: 'Category', value: product.category?.name },
              { label: 'Brand', value: product.brand?.name },
              {
                label: 'Published',
                value: product.publishedAt ? <Time value={product.publishedAt} /> : 'Never',
              },
              { label: 'Updated', value: <Time value={product.updatedAt} /> },
            ]}
          />
          {can(PERMISSIONS.AUDIT_READ) && (
            <Link
              to={`/admin/audit-logs?targetType=product&targetId=${product.id}`}
              className="mt-4 inline-block text-sm font-medium text-brand-700 hover:underline"
            >
              View activity
            </Link>
          )}
        </AdminCard>
      </div>
    </>
  );
}

/**
 * /admin/products/:productId[?tab=details|variants|inventory|images|seo] (needs `product:read`).
 */
export default function ProductDetailPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.PRODUCT_READ}>
      <ProductDetail />
    </PermissionGuard>
  );
}
