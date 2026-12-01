import { useState } from 'react';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import Button from '../../../../components/ui/Button.jsx';
import { usePermissions } from '../../../../hooks/usePermissions.js';
import { AdminEmptyState } from '../../components/AdminStates.jsx';
import AdminTable from '../../components/AdminTable.jsx';
import { StockBadge } from '../components/CatalogueBadges.jsx';
import InventoryAdjustmentDialog from '../inventory/InventoryAdjustmentDialog.jsx';
import InventoryHistory from '../inventory/InventoryHistory.jsx';
import { variantLabel } from './productValues.js';

/** Stock per variant with adjustments (`inventory:update`) and the product's stock history. */
export default function ProductInventoryTab({ product }) {
  const { can } = usePermissions();
  const [adjusting, setAdjusting] = useState(null);
  const canAdjust = can(PERMISSIONS.INVENTORY_UPDATE);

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
      key: 'stock',
      header: 'In stock',
      render: (v) => (
        <div className="flex items-center gap-2">
          <span className="tabular-nums">{v.stock}</span>
          <StockBadge status={v.stockStatus} />
        </div>
      ),
    },
    {
      key: 'threshold',
      header: 'Low-stock threshold',
      className: 'hidden sm:table-cell',
      render: (v) => v.lowStockThreshold ?? <span className="text-slate-500">Default (5)</span>,
    },
    ...(canAdjust
      ? [
          {
            key: 'actions',
            header: <span className="sr-only">Actions</span>,
            className: 'text-right',
            render: (v) => (
              <Button
                variant="secondary"
                size="sm"
                aria-label={`Adjust stock of ${v.sku}`}
                onClick={() =>
                  setAdjusting({
                    productId: product.id,
                    variantId: v.id,
                    sku: v.sku,
                    label: `${product.name} · ${variantLabel(v)}`,
                    stock: v.stock,
                  })
                }
              >
                Adjust
              </Button>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Stock levels</h3>
          <p className="text-sm text-slate-600">
            {canAdjust
              ? 'Adjust stock with a reason; every change is kept in the history below.'
              : 'Your role can view stock but not adjust it.'}
          </p>
        </div>
        {product.variants.length ? (
          <AdminTable caption="Stock levels" columns={columns} rows={product.variants} />
        ) : (
          <AdminEmptyState
            icon="layers"
            title="No variants yet"
            description="Add a variant (SKU and price) to track its stock."
          />
        )}
      </section>
      {can(PERMISSIONS.INVENTORY_READ) && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Stock history</h3>
          <InventoryHistory productId={product.id} caption="Stock history of this product" />
        </section>
      )}
      {adjusting && (
        <InventoryAdjustmentDialog target={adjusting} onClose={() => setAdjusting(null)} />
      )}
    </div>
  );
}
