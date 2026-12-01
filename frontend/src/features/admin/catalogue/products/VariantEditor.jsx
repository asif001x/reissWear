import { useState } from 'react';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { CATALOGUE_LIMITS, PRODUCT_TYPES } from '@shop/shared/constants/catalogue';
import Button from '../../../../components/ui/Button.jsx';
import ConfirmDialog from '../../../../components/ui/ConfirmDialog.jsx';
import Icon from '../../../../components/ui/Icon.jsx';
import { usePermissions } from '../../../../hooks/usePermissions.js';
import { applyServerErrors } from '../../../../lib/formErrors.js';
import { formatMoney } from '../../../../lib/formatMoney.js';
import {
  useAddVariantMutation,
  useRemoveVariantMutation,
  useUpdateVariantMutation,
} from '../../api/productsApi.js';
import { AdminEmptyState } from '../../components/AdminStates.jsx';
import AdminTable from '../../components/AdminTable.jsx';
import { useNotify } from '../../useNotify.js';
import { StockBadge, VariantStatusBadge } from '../components/CatalogueBadges.jsx';
import { changedFields } from '../forms.js';
import { VARIANT_FIELDS, variantBodyOf, variantLabel } from './productValues.js';
import VariantDialog from './VariantDialog.jsx';

/**
 * The product's variants: SKU, option values, prices, stock and status. Adding needs the options
 * of a variable product first; a simple product has exactly one variant.
 */
export default function VariantEditor({ product, readOnly }) {
  const { can } = usePermissions();
  const notify = useNotify();
  const [addVariant, addState] = useAddVariantMutation();
  const [updateVariant, updateState] = useUpdateVariantMutation();
  const [removeVariant, removeState] = useRemoveVariantMutation();
  const [editing, setEditing] = useState(null); // 'new' | variant
  const [removing, setRemoving] = useState(null);
  const [formError, setFormError] = useState(null);

  const isSimple = product.type === PRODUCT_TYPES.SIMPLE;
  const canAdd =
    !readOnly &&
    (isSimple ? product.variants.length === 0 : product.options.length > 0) &&
    product.variants.length < CATALOGUE_LIMITS.PRODUCT_MAX_VARIANTS;

  const close = () => {
    setEditing(null);
    setFormError(null);
  };

  const onSubmit = async (body, setError) => {
    setFormError(null);
    const isNew = editing === 'new';
    let result;
    if (isNew) {
      result = await addVariant({ productId: product.id, ...body });
    } else {
      const changes = changedFields(body, variantBodyOf(editing, product));
      delete changes.initialStock;
      if (Object.keys(changes).length === 0) {
        close();
        return;
      }
      result = await updateVariant({ productId: product.id, variantId: editing.id, ...changes });
    }
    if (!result.error) {
      notify({ message: isNew ? `Variant ${body.sku} added.` : 'Variant saved.' });
      close();
      return;
    }
    if (!applyServerErrors(result.error, setError, VARIANT_FIELDS)) setFormError(result.error);
  };

  const columns = [
    {
      key: 'variant',
      header: 'Variant',
      render: (v) => (
        <div>
          <p className="font-mono text-xs font-medium text-slate-900">{v.sku}</p>
          <p className="text-xs text-slate-500">{variantLabel(v)}</p>
        </div>
      ),
    },
    {
      key: 'price',
      header: 'Price',
      className: 'whitespace-nowrap',
      render: (v) => (
        <span>
          {formatMoney(v.price)}
          {v.compareAtPrice !== null && (
            <span className="ml-2 text-xs text-slate-500 line-through">
              {formatMoney(v.compareAtPrice)}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'stock',
      header: 'Stock',
      render: (v) => (
        <div className="flex items-center gap-2">
          <span className="tabular-nums">{v.stock}</span>
          <StockBadge status={v.stockStatus} />
        </div>
      ),
    },
    { key: 'status', header: 'Status', render: (v) => <VariantStatusBadge status={v.status} /> },
    ...(readOnly
      ? []
      : [
          {
            key: 'actions',
            header: <span className="sr-only">Actions</span>,
            className: 'text-right',
            render: (v) => (
              <div className="flex justify-end gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Edit ${v.sku}`}
                  onClick={() => setEditing(v)}
                >
                  Edit
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${v.sku}`}
                  onClick={() => setRemoving(v)}
                >
                  Remove
                </Button>
              </div>
            ),
          },
        ]),
  ];

  return (
    <div className="space-y-4">
      {product.variants.length === 0 ? (
        <AdminEmptyState
          icon="layers"
          title="No variants yet"
          description={
            isSimple
              ? 'Add the SKU and price to make this product sellable.'
              : product.options.length
                ? 'Add one variant per combination of options you sell.'
                : 'Save the options first, then add a variant per combination.'
          }
        />
      ) : (
        <AdminTable caption="Variants" columns={columns} rows={product.variants} />
      )}
      {canAdd && (
        <div className="flex justify-end">
          <Button size="sm" onClick={() => setEditing('new')}>
            <Icon name="plus" className="size-4" />
            {isSimple ? 'Add SKU and price' : 'Add variant'}
          </Button>
        </div>
      )}

      {editing && (
        <VariantDialog
          open
          onClose={close}
          product={product}
          variant={editing === 'new' ? null : editing}
          canSetStock={can(PERMISSIONS.INVENTORY_UPDATE)}
          onSubmit={onSubmit}
          isLoading={addState.isLoading || updateState.isLoading}
          formError={formError}
        />
      )}
      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => {
          setRemoving(null);
          removeState.reset();
        }}
        onConfirm={async () => {
          const result = await removeVariant({ productId: product.id, variantId: removing.id });
          if (!result.error) {
            notify({ message: `Variant ${removing.sku} removed.` });
            setRemoving(null);
          }
        }}
        title={removing ? `Remove variant ${removing.sku}?` : ''}
        confirmLabel="Remove variant"
        loading={removeState.isLoading}
        error={removeState.error}
      >
        <p>
          Only variants without stock can be removed. Its stock history stays in the inventory
          records.
        </p>
      </ConfirmDialog>
    </div>
  );
}
