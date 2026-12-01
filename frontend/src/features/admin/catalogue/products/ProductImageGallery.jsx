import { useState } from 'react';
import { CATALOGUE_LIMITS } from '@shop/shared/constants/catalogue';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import Button from '../../../../components/ui/Button.jsx';
import ConfirmDialog from '../../../../components/ui/ConfirmDialog.jsx';
import Icon from '../../../../components/ui/Icon.jsx';
import { usePermissions } from '../../../../hooks/usePermissions.js';
import {
  useRemoveProductImageMutation,
  useReorderProductImagesMutation,
  useUpdateProductImageMutation,
  useUploadProductImageMutation,
} from '../../api/productsApi.js';
import { Pill } from '../../components/AdminStatusBadge.jsx';
import { AdminEmptyState } from '../../components/AdminStates.jsx';
import { useNotify } from '../../useNotify.js';
import ImageFileButton from '../components/ImageFileButton.jsx';

const MAX = CATALOGUE_LIMITS.PRODUCT_MAX_IMAGES;

function AltText({ image, index, disabled, onSave }) {
  const [alt, setAlt] = useState(image.alt);
  const id = `alt-${image.id}`;
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (alt.trim() !== image.alt) onSave(alt.trim());
      }}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <label htmlFor={id} className="block text-xs font-medium text-slate-600">
          Alt text for image {index + 1}
        </label>
        <input
          id={id}
          value={alt}
          maxLength={200}
          disabled={disabled}
          placeholder="Describe the image"
          onChange={(event) => setAlt(event.target.value)}
          className="block h-8 w-full rounded-md border border-slate-300 px-2 text-sm focus:border-brand-600 focus:ring-1 focus:ring-brand-600 focus:outline-none disabled:bg-slate-50"
        />
      </div>
      {!disabled && (
        <Button type="submit" variant="secondary" size="sm" disabled={alt.trim() === image.alt}>
          Save
        </Button>
      )}
    </form>
  );
}

/**
 * Product gallery: upload, order (the first image is the primary one, used in lists and as the
 * default for variants), alt text and removal. Every action is saved at once.
 */
export default function ProductImageGallery({ product, readOnly }) {
  const { can } = usePermissions();
  const notify = useNotify();
  const [upload, uploadState] = useUploadProductImageMutation();
  const [updateImage] = useUpdateProductImageMutation();
  const [reorder, reorderState] = useReorderProductImagesMutation();
  const [remove, removeState] = useRemoveProductImageMutation();
  const [problem, setProblem] = useState(null);
  const [removing, setRemoving] = useState(null);

  const images = product.images;
  const canUpload = !readOnly && can(PERMISSIONS.MEDIA_UPLOAD) && images.length < MAX;

  const report = (result, message) => {
    if (result.error) notify({ tone: 'error', message: result.error.message });
    else notify({ message });
  };
  const move = async (index, to) => {
    const ids = images.map((img) => img.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(to, 0, moved);
    report(
      await reorder({ productId: product.id, imageIds: ids }),
      to === 0 ? 'Primary image changed.' : 'Order saved.',
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          {images.length} of {MAX} images. JPEG, PNG, WebP or AVIF up to 5 MB; stored as WebP
          without location data.
        </p>
        {!readOnly && (
          <ImageFileButton
            label="Upload image"
            variant="primary"
            disabled={!canUpload}
            loading={uploadState.isLoading}
            onProblem={setProblem}
            onFile={async (file) => {
              setProblem(null);
              const result = await upload({ productId: product.id, file });
              if (result.error) setProblem(result.error.message);
              else notify({ message: 'Image uploaded.' });
            }}
          />
        )}
      </div>
      {!readOnly && !can(PERMISSIONS.MEDIA_UPLOAD) && (
        <p className="text-sm text-slate-600">
          Your role cannot upload images (needs Media: Upload).
        </p>
      )}
      {problem && (
        <p role="alert" className="text-sm text-red-700">
          {problem}
        </p>
      )}

      {images.length === 0 ? (
        <AdminEmptyState
          icon="image"
          title="No images yet"
          description="A product needs at least one image before it can be published."
        />
      ) : (
        <ol aria-label="Product images" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {images.map((image, index) => (
            <li
              key={image.id}
              className="space-y-3 rounded-lg border border-slate-200 bg-white p-3"
            >
              <div className="relative aspect-[4/5] overflow-hidden rounded-md bg-slate-50">
                <img
                  src={image.url}
                  alt={image.alt || `${product.name}, image ${index + 1}`}
                  className="size-full object-cover"
                />
                {index === 0 && (
                  <span className="absolute top-2 left-2">
                    <Pill tone="brand">
                      <Icon name="star" className="size-3" />
                      Primary
                    </Pill>
                  </span>
                )}
              </div>
              <AltText
                key={image.alt}
                image={image}
                index={index}
                disabled={readOnly}
                onSave={async (alt) =>
                  report(
                    await updateImage({ productId: product.id, imageId: image.id, alt }),
                    'Alt text saved.',
                  )
                }
              />
              {!readOnly && (
                <div className="flex flex-wrap items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Move image ${index + 1} earlier`}
                    disabled={index === 0 || reorderState.isLoading}
                    onClick={() => move(index, index - 1)}
                  >
                    <Icon name="chevronLeft" className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Move image ${index + 1} later`}
                    disabled={index === images.length - 1 || reorderState.isLoading}
                    onClick={() => move(index, index + 1)}
                  >
                    <Icon name="chevronRight" className="size-4" />
                  </Button>
                  {index > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={reorderState.isLoading}
                      aria-label={`Make image ${index + 1} the primary image`}
                      onClick={() => move(index, 0)}
                    >
                      Make primary
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-auto text-red-700 hover:bg-red-50"
                    aria-label={`Remove image ${index + 1}`}
                    onClick={() => setRemoving({ image, index })}
                  >
                    <Icon name="trash" className="size-4" />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}

      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => {
          setRemoving(null);
          removeState.reset();
        }}
        onConfirm={async () => {
          const result = await remove({ productId: product.id, imageId: removing.image.id });
          if (!result.error) {
            notify({ message: 'Image removed.' });
            setRemoving(null);
          }
        }}
        title={removing ? `Remove image ${removing.index + 1}?` : ''}
        confirmLabel="Remove image"
        loading={removeState.isLoading}
        error={removeState.error}
      >
        <p>The image is deleted. Variants that showed it fall back to the primary image.</p>
      </ConfirmDialog>
    </div>
  );
}
