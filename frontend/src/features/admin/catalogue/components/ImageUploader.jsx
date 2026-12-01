import { useState } from 'react';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import Button from '../../../../components/ui/Button.jsx';
import Icon from '../../../../components/ui/Icon.jsx';
import { usePermissions } from '../../../../hooks/usePermissions.js';
import { useUploadMediaMutation } from '../../api/catalogueApi.js';
import ImageFileButton from './ImageFileButton.jsx';

/**
 * A single image field (category image, brand logo). Uploading goes to POST /admin/media at once
 * (needs `media:upload`); the form then saves the returned id. `value` and `onChange` use
 * `{ mediaId, url, width, height } | null`.
 */
export default function ImageUploader({ label, value, onChange, error, hint, disabled }) {
  const { can } = usePermissions();
  const canUpload = can(PERMISSIONS.MEDIA_UPLOAD);
  const [upload, { isLoading }] = useUploadMediaMutation();
  const [problem, setProblem] = useState(null);
  const message = problem ?? error;

  const handleFile = async (file) => {
    setProblem(null);
    try {
      const media = await upload(file).unwrap();
      onChange({ mediaId: media.id, url: media.url, width: media.width, height: media.height });
    } catch (err) {
      setProblem(err.message ?? 'The image could not be uploaded.');
    }
  };

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-stone-700">{label}</legend>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-slate-50">
          {value?.url ? (
            <img src={value.url} alt={`${label} preview`} className="size-full object-contain" />
          ) : (
            <span className="flex flex-col items-center text-xs text-slate-500">
              <Icon name="image" className="size-6" />
              No image
            </span>
          )}
        </div>
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <ImageFileButton
              label={value ? 'Replace image' : 'Upload image'}
              disabled={disabled || !canUpload}
              loading={isLoading}
              onFile={handleFile}
              onProblem={setProblem}
            />
            {value && (
              <Button
                variant="ghost"
                size="sm"
                disabled={disabled || isLoading}
                onClick={() => {
                  setProblem(null);
                  onChange(null);
                }}
              >
                Remove
              </Button>
            )}
          </div>
          <p className="text-xs text-slate-500">
            {canUpload
              ? (hint ?? 'JPEG, PNG, WebP or AVIF, up to 5 MB. Saved when you save the form.')
              : 'Your role cannot upload images (needs Media: Upload).'}
          </p>
          {message && (
            <p role="alert" className="text-sm text-red-700">
              {message}
            </p>
          )}
        </div>
      </div>
    </fieldset>
  );
}
