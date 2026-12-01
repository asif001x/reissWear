import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { PRODUCT_STATUSES } from '@shop/shared/constants/catalogue';
import Alert from '../../../../components/ui/Alert.jsx';
import Button from '../../../../components/ui/Button.jsx';
import ConfirmDialog from '../../../../components/ui/ConfirmDialog.jsx';
import { usePermissions } from '../../../../hooks/usePermissions.js';
import { useDeleteProductMutation, useUpdateProductMutation } from '../../api/productsApi.js';
import { useNotify } from '../../useNotify.js';

const { DRAFT, ACTIVE, ARCHIVED } = PRODUCT_STATUSES;

/** Where each publishing problem is fixed. */
const ISSUE_TABS = {
  categoryId: 'details',
  brandId: 'details',
  images: 'images',
  options: 'variants',
  variants: 'variants',
};

/** What still stops the product from going live (from the API's checklist or refusal). */
export function PublishingChecklist({
  issues,
  onGoTo,
  title = 'Before this product can be published',
}) {
  if (!issues?.length) return null;
  return (
    <Alert tone="warning" title={title}>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        {issues.map((issue) => (
          <li key={`${issue.path}-${issue.message}`}>
            {issue.message}
            {onGoTo && ISSUE_TABS[issue.path] && (
              <>
                {' · '}
                <button
                  type="button"
                  className="font-medium underline"
                  onClick={() => onGoTo(ISSUE_TABS[issue.path])}
                >
                  Fix
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </Alert>
  );
}

const CONFIRM = {
  archive: {
    title: 'Archive this product?',
    body: 'It is hidden from the shop and from new orders. You can restore it as a draft later.',
    label: 'Archive product',
    status: ARCHIVED,
    done: 'Product archived.',
  },
  unpublish: {
    title: 'Unpublish this product?',
    body: 'It is hidden from the shop until you publish it again.',
    label: 'Unpublish',
    status: DRAFT,
    done: 'Product moved back to draft.',
  },
};

/**
 * Lifecycle buttons for the product header. Publishing is checked by the API; a refusal lists
 * every problem. Deleting is only offered for drafts and archived products.
 */
export default function ProductStatusActions({ product, onGoTo }) {
  const { can } = usePermissions();
  const notify = useNotify();
  const navigate = useNavigate();
  const [updateProduct, updateState] = useUpdateProductMutation();
  const [deleteProduct, deleteState] = useDeleteProductMutation();
  const [confirm, setConfirm] = useState(null); // 'archive' | 'unpublish' | 'delete'
  const [publishError, setPublishError] = useState(null);

  const setStatus = async (status, message) => {
    setPublishError(null);
    const result = await updateProduct({ productId: product.id, status });
    if (result.error) {
      if (result.error.code === ERROR_CODES.PRODUCT_NOT_PUBLISHABLE) setPublishError(result.error);
      else notify({ tone: 'error', message: result.error.message });
      return false;
    }
    notify({ message });
    return true;
  };

  const canUpdate = can(PERMISSIONS.PRODUCT_UPDATE);
  const busy = updateState.isLoading;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {canUpdate && product.status !== ACTIVE && (
          <Button
            loading={busy}
            onClick={() => setStatus(ACTIVE, 'Product published.')}
            disabled={!product.publishing.ready}
            title={product.publishing.ready ? undefined : 'Fix the checklist first'}
          >
            {product.status === ARCHIVED ? 'Restore and publish' : 'Publish'}
          </Button>
        )}
        {canUpdate && product.status === ACTIVE && (
          <Button variant="secondary" onClick={() => setConfirm('unpublish')}>
            Unpublish
          </Button>
        )}
        {canUpdate && product.status !== ARCHIVED && (
          <Button variant="secondary" onClick={() => setConfirm('archive')}>
            Archive
          </Button>
        )}
        {canUpdate && product.status === ARCHIVED && (
          <Button
            variant="secondary"
            loading={busy}
            onClick={() => setStatus(DRAFT, 'Product restored as a draft.')}
          >
            Restore as draft
          </Button>
        )}
        {can(PERMISSIONS.PRODUCT_DELETE) && product.status !== ACTIVE && (
          <Button variant="danger" onClick={() => setConfirm('delete')}>
            Delete
          </Button>
        )}
      </div>
      {publishError && (
        <PublishingChecklist
          title={publishError.message}
          issues={Array.isArray(publishError.details) ? publishError.details : []}
          onGoTo={onGoTo}
        />
      )}

      {confirm && confirm !== 'delete' && (
        <ConfirmDialog
          open
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            if (await setStatus(CONFIRM[confirm].status, CONFIRM[confirm].done)) setConfirm(null);
          }}
          title={CONFIRM[confirm].title}
          confirmLabel={CONFIRM[confirm].label}
          tone="primary"
          loading={busy}
        >
          <p>{CONFIRM[confirm].body}</p>
        </ConfirmDialog>
      )}
      <ConfirmDialog
        open={confirm === 'delete'}
        onClose={() => {
          setConfirm(null);
          deleteState.reset();
        }}
        onConfirm={async () => {
          const result = await deleteProduct(product.id);
          if (!result.error) {
            notify({ message: `Product "${product.name}" deleted.` });
            navigate('/admin/products', { replace: true });
          }
        }}
        title={`Delete "${product.name}"?`}
        confirmLabel="Delete product"
        loading={deleteState.isLoading}
        error={deleteState.error}
      >
        <p>
          The product is removed from the admin and can never be published again. Its stock history
          and past orders keep their records. This cannot be undone.
        </p>
      </ConfirmDialog>
    </div>
  );
}
