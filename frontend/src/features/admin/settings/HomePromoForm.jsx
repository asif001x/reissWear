import { Controller, useForm } from 'react-hook-form';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { HOME_HERO_LIMITS as H } from '@shop/shared/constants/settings';
import { homePromoForm } from '@shop/shared/schemas/settings';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Checkbox from '../../../components/ui/Checkbox.jsx';
import Input from '../../../components/ui/Input.jsx';
import Textarea from '../../../components/ui/Textarea.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { applyServerErrors } from '../../../lib/formErrors.js';
import { useUpdateAdminSettingsMutation } from '../api/settingsApi.js';
import ImageUploader from '../catalogue/components/ImageUploader.jsx';
import { apiResolver, changedFields } from '../catalogue/forms.js';
import { useNotify } from '../useNotify.js';

const TEXT_FIELDS = ['eyebrow', 'title', 'body', 'ctaLabel', 'ctaLink', 'imageAlt'];
const FIELDS = ['enabled', 'imageId', ...TEXT_FIELDS];
const ALIASES = Object.fromEntries(FIELDS.map((f) => [`homePromo.${f}`, f]));

const toForm = (promo) => ({
  ...Object.fromEntries(TEXT_FIELDS.map((f) => [f, promo[f] ?? ''])),
  enabled: Boolean(promo.enabled),
  image: promo.image ?? null,
});

/** Form values → the `homePromo` body (validated by the same shared schema as the API). */
const toBody = (values) => ({
  ...Object.fromEntries(TEXT_FIELDS.map((f) => [f, String(values[f] ?? '').trim()])),
  enabled: Boolean(values.enabled),
  imageId: values.image?.mediaId ?? null,
});

/**
 * Home page promo banner (below the product rails): shown or hidden, its text, one button and
 * a photo. Saves only the changed fields; the form is reset to the values the server returns.
 */
export default function HomePromoForm({ promo }) {
  const notify = useNotify();
  const { can } = usePermissions();
  const canUpdate = can(PERMISSIONS.SETTINGS_UPDATE);
  const [update, { isLoading, error }] = useUpdateAdminSettingsMutation();
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm({
    resolver: apiResolver(homePromoForm, toBody),
    defaultValues: toForm(promo),
  });
  const disabled = !canUpdate || isLoading;

  const onSubmit = async (body) => {
    const changes = changedFields(body, toBody(toForm(promo)));
    if (!Object.keys(changes).length) {
      notify({ tone: 'info', message: 'Nothing to save.' });
      return;
    }
    const result = await update({ homePromo: changes });
    if (result.error) {
      applyServerErrors(result.error, setError, FIELDS, ALIASES);
      return;
    }
    reset(toForm(result.data.homePromo));
    notify({ tone: 'success', message: 'Promo banner saved. The shop shows it now.' });
  };

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      {error && error.code !== 'VALIDATION_ERROR' && <Alert tone="error">{error.message}</Alert>}
      <fieldset disabled={disabled} className="space-y-4">
        <Checkbox error={errors.enabled?.message} {...register('enabled')}>
          Show the promo banner on the home page
        </Checkbox>
        <div className="grid gap-4 md:grid-cols-2">
          <Input
            label="Promo small heading (optional)"
            hint={`Above the heading. At most ${H.EYEBROW_MAX} characters.`}
            error={errors.eyebrow?.message}
            {...register('eyebrow')}
          />
          <Input
            label="Promo heading"
            hint={`At most ${H.TITLE_MAX} characters.`}
            error={errors.title?.message}
            {...register('title')}
          />
        </div>
        <Textarea
          label="Promo text (optional)"
          rows={2}
          hint={`At most ${H.BODY_MAX} characters.`}
          error={errors.body?.message}
          {...register('body')}
        />
        <div className="grid gap-4 md:grid-cols-2">
          <Input
            label="Promo button text"
            hint="Empty: the button is hidden."
            error={errors.ctaLabel?.message}
            {...register('ctaLabel')}
          />
          <Input
            label="Promo button link"
            placeholder="/c/home"
            hint="A page of this shop, starting with /."
            error={errors.ctaLink?.message}
            {...register('ctaLink')}
          />
        </div>
        <Controller
          control={control}
          name="image"
          render={({ field }) => (
            <ImageUploader
              label="Promo photo"
              value={field.value}
              onChange={field.onChange}
              disabled={disabled}
              error={errors.imageId?.message}
              hint="A wide photo (e.g. 1600 × 700 px). Remove it to use the built-in photo."
            />
          )}
        />
        <Input
          label="Promo photo alt text"
          hint="What the photo shows, for screen readers."
          error={errors.imageAlt?.message}
          {...register('imageAlt')}
        />
      </fieldset>
      {canUpdate && (
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={isLoading} disabled={!isDirty}>
            Save promo banner
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={!isDirty || isLoading}
            onClick={() => reset(toForm(promo))}
          >
            Discard changes
          </Button>
        </div>
      )}
    </form>
  );
}
