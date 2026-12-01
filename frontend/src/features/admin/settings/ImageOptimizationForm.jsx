import { useForm } from 'react-hook-form';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { IMAGE_OPTIMIZATION_BOUNDS as B } from '@shop/shared/constants/settings';
import { imageOptimizationSettings } from '@shop/shared/schemas/settings';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Checkbox from '../../../components/ui/Checkbox.jsx';
import Input from '../../../components/ui/Input.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { config } from '../../../lib/config.js';
import { applyServerErrors } from '../../../lib/formErrors.js';
import { useUpdateAdminSettingsMutation } from '../api/settingsApi.js';
import { apiResolver, changedFields } from '../catalogue/forms.js';
import { useNotify } from '../useNotify.js';

const FIELDS = ['enabled', 'quality'];
const ALIASES = Object.fromEntries(FIELDS.map((f) => [`imageOptimization.${f}`, f]));

const toForm = (value) => ({ enabled: Boolean(value.enabled), quality: String(value.quality) });
const toBody = (values) => ({
  enabled: Boolean(values.enabled),
  quality: String(values.quality ?? '').trim() === '' ? Number.NaN : Number(values.quality),
});

/**
 * Image optimisation by the host (Vercel): ON/OFF and quality. The shop then asks Vercel for
 * each image at the size it is shown (WebP/AVIF), falling back to the original if that fails.
 * Only works in a build made for Vercel (VITE_IMAGE_OPTIMIZER=vercel): the form says so.
 */
export default function ImageOptimizationForm({ imageOptimization }) {
  const notify = useNotify();
  const { can } = usePermissions();
  const canUpdate = can(PERMISSIONS.SETTINGS_UPDATE);
  const [update, { isLoading, error }] = useUpdateAdminSettingsMutation();
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm({
    resolver: apiResolver(imageOptimizationSettings, toBody),
    defaultValues: toForm(imageOptimization),
  });
  const supported = config.imageOptimizer === 'vercel';

  const onSubmit = async (body) => {
    const changes = changedFields(body, toBody(toForm(imageOptimization)));
    if (!Object.keys(changes).length) {
      notify({ tone: 'info', message: 'Nothing to save.' });
      return;
    }
    const result = await update({ imageOptimization: changes });
    if (result.error) {
      applyServerErrors(result.error, setError, FIELDS, ALIASES);
      return;
    }
    reset(toForm(result.data.imageOptimization));
    notify({ tone: 'success', message: 'Image settings saved. The shop uses them now.' });
  };

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      {error && error.code !== 'VALIDATION_ERROR' && <Alert tone="error">{error.message}</Alert>}
      {!supported && (
        <Alert tone="info" title="Not active on this site">
          This build of the shop is not set up for Vercel image optimisation, so images are shown as
          uploaded even when it is on. It works on Vercel with{' '}
          <code className="font-mono text-xs">VITE_IMAGE_OPTIMIZER=vercel</code> (see
          frontend/vercel.json).
        </Alert>
      )}
      <fieldset disabled={!canUpdate || isLoading} className="space-y-4">
        <Checkbox error={errors.enabled?.message} {...register('enabled')}>
          Optimise shop images (resized to the size shown, WebP/AVIF)
        </Checkbox>
        <p className="text-xs text-slate-500">
          Faster pages, less data for customers. Each optimised image counts towards your Vercel
          plan&apos;s image optimisation quota; if it fails, the original image is shown. The admin
          area always shows the originals.
        </p>
        <div className="max-w-xs">
          <Input
            label="Image quality"
            type="number"
            inputMode="numeric"
            min={B.QUALITY_MIN}
            max={B.QUALITY_MAX}
            step={1}
            hint={`${B.QUALITY_MIN}–${B.QUALITY_MAX}. 75 is a good balance; higher is sharper but larger.`}
            error={errors.quality?.message}
            {...register('quality')}
          />
        </div>
      </fieldset>
      {canUpdate && (
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={isLoading} disabled={!isDirty}>
            Save image settings
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={!isDirty || isLoading}
            onClick={() => reset(toForm(imageOptimization))}
          >
            Discard changes
          </Button>
        </div>
      )}
    </form>
  );
}
