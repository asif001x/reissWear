import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { HOME_HERO_LIMITS as H, HOME_HERO_MODES } from '@shop/shared/constants/settings';
import { homeHeroForm } from '@shop/shared/schemas/settings';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Icon from '../../../components/ui/Icon.jsx';
import Input from '../../../components/ui/Input.jsx';
import Textarea from '../../../components/ui/Textarea.jsx';
import { cn } from '../../../lib/cn.js';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { applyServerErrors } from '../../../lib/formErrors.js';
import { useUpdateAdminSettingsMutation } from '../api/settingsApi.js';
import ImageUploader from '../catalogue/components/ImageUploader.jsx';
import { apiResolver, changedFields } from '../catalogue/forms.js';
import { useNotify } from '../useNotify.js';

const MODES = [
  {
    value: HOME_HERO_MODES.CLASSIC,
    label: 'Built-in banner',
    description: 'Heading, text and two buttons beside a photo, all editable.',
  },
  {
    value: HOME_HERO_MODES.SLIDER,
    label: 'Image slider',
    description: `Your own banner images (up to ${H.SLIDES_MAX}), changed automatically.`,
  },
];

const CLASSIC_TEXT = [
  'eyebrow',
  'title',
  'body',
  'imageAlt',
  'primaryCtaLabel',
  'primaryCtaLink',
  'secondaryCtaLabel',
  'secondaryCtaLink',
];

const toForm = (hero) => ({
  ...Object.fromEntries(CLASSIC_TEXT.map((f) => [f, hero[f] ?? ''])),
  image: hero.image ?? null,
  mode: hero.mode,
  intervalSeconds: String(hero.intervalSeconds),
  slides: hero.slides.map((s) => ({ image: s.image, alt: s.alt, link: s.link })),
});

/** Form values → the `homeHero` body (validated by the same shared schema as the API). */
const toBody = (values) => ({
  ...Object.fromEntries(CLASSIC_TEXT.map((f) => [f, String(values[f] ?? '').trim()])),
  imageId: values.image?.mediaId ?? null,
  mode: values.mode,
  intervalSeconds: Number(values.intervalSeconds),
  slides: values.slides.map((s) => ({
    imageId: s.image?.mediaId ?? '',
    alt: String(s.alt ?? '').trim(),
    link: String(s.link ?? '').trim(),
  })),
});

const FIELDS = ['mode', 'intervalSeconds', 'slides', 'imageId', ...CLASSIC_TEXT];
const ALIASES = Object.fromEntries(FIELDS.map((f) => [`homeHero.${f}`, f]));
const emptySlide = { image: null, alt: '', link: '' };

/** Error of a slide field, from the schema (`slides.0.link`). */
const slideError = (errors, index, field) => errors.slides?.[index]?.[field]?.message;
const imageError = (errors, index, image) =>
  slideError(errors, index, 'imageId') &&
  (image ? slideError(errors, index, 'imageId') : 'Upload an image or remove this slide.');

/**
 * Home page banner: the built-in design or an image slider of up to 5 uploaded images (each
 * with alt text and an optional link inside the shop), changed every few seconds. Saves only
 * the changed fields; the form is reset to the values the server returns.
 */
export default function HomeHeroForm({ hero }) {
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
    resolver: apiResolver(homeHeroForm, toBody),
    defaultValues: toForm(hero),
  });
  const { fields, append, remove, move } = useFieldArray({ control, name: 'slides' });
  const mode = useWatch({ control, name: 'mode' });
  const disabled = !canUpdate || isLoading;

  const onSubmit = async (body) => {
    const changes = changedFields(body, toBody(toForm(hero)));
    if (!Object.keys(changes).length) {
      notify({ tone: 'info', message: 'Nothing to save.' });
      return;
    }
    const result = await update({ homeHero: changes });
    if (result.error) {
      applyServerErrors(result.error, setError, FIELDS, ALIASES);
      return;
    }
    reset(toForm(result.data.homeHero));
    notify({ tone: 'success', message: 'Home page banner saved. The shop shows it now.' });
  };

  const listError = errors.slides?.message ?? errors.slides?.root?.message;

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      {error && error.code !== 'VALIDATION_ERROR' && <Alert tone="error">{error.message}</Alert>}
      <fieldset disabled={disabled} className="space-y-6">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-stone-700">Banner type</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {MODES.map((m) => (
              <label
                key={m.value}
                className={cn(
                  'flex cursor-pointer gap-3 rounded-md border p-3 text-sm',
                  mode === m.value ? 'border-slate-900 bg-slate-50' : 'border-slate-200',
                )}
              >
                <input type="radio" value={m.value} className="mt-1" {...register('mode')} />
                <span>
                  <span className="block font-medium text-slate-900">{m.label}</span>
                  <span className="block text-slate-600">{m.description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {mode === HOME_HERO_MODES.CLASSIC && (
          <div className="space-y-4 border-t border-slate-100 pt-6">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Built-in banner</h3>
              <p className="text-xs text-slate-500">
                Heading, text and buttons beside a photo. Plain text only.
              </p>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <Input
                label="Small heading (optional)"
                hint={`Above the heading, e.g. a season. At most ${H.EYEBROW_MAX} characters.`}
                error={errors.eyebrow?.message}
                {...register('eyebrow')}
              />
              <Input
                label="Heading"
                hint={`At most ${H.TITLE_MAX} characters.`}
                error={errors.title?.message}
                {...register('title')}
              />
            </div>
            <Textarea
              label="Text (optional)"
              rows={3}
              hint={`At most ${H.BODY_MAX} characters.`}
              error={errors.body?.message}
              {...register('body')}
            />
            <Controller
              control={control}
              name="image"
              render={({ field: photo }) => (
                <ImageUploader
                  label="Banner photo"
                  value={photo.value}
                  onChange={photo.onChange}
                  disabled={disabled}
                  error={errors.imageId?.message}
                  hint="Beside the text (a tall or square photo works best). Remove it to use the built-in photo."
                />
              )}
            />
            <Input
              label="Photo alt text"
              hint="What the photo shows, for screen readers."
              error={errors.imageAlt?.message}
              {...register('imageAlt')}
            />
            {[
              ['primaryCta', 'First button (dark)'],
              ['secondaryCta', 'Second button (outlined)'],
            ].map(([cta, label]) => (
              <fieldset key={cta} className="grid gap-4 md:grid-cols-2">
                <legend className="mb-2 text-sm font-medium text-stone-700">{label}</legend>
                <Input
                  label={`${label}: text`}
                  hint="Empty: the button is hidden."
                  error={errors[`${cta}Label`]?.message}
                  {...register(`${cta}Label`)}
                />
                <Input
                  label={`${label}: link`}
                  placeholder="/products"
                  hint="A page of this shop, starting with /."
                  error={errors[`${cta}Link`]?.message}
                  {...register(`${cta}Link`)}
                />
              </fieldset>
            ))}
          </div>
        )}

        {mode === HOME_HERO_MODES.SLIDER && (
          <div className="space-y-4 border-t border-slate-100 pt-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Slider images ({fields.length}/{H.SLIDES_MAX})
                </h3>
                <p className="text-xs text-slate-500">
                  Shown in this order. Use wide images of the same size (e.g. 1600 × 400 px); the
                  banner takes the shape of the first one.
                </p>
              </div>
              <div className="w-40">
                <Input
                  label="Change every (seconds)"
                  type="number"
                  min={H.INTERVAL_MIN}
                  max={H.INTERVAL_MAX}
                  step={1}
                  error={errors.intervalSeconds?.message}
                  {...register('intervalSeconds')}
                />
              </div>
            </div>

            {listError && (
              <p role="alert" className="text-sm text-red-700">
                {listError}
              </p>
            )}

            <ol className="space-y-4">
              {fields.map((field, index) => (
                <li
                  key={field.id}
                  aria-label={`Slide ${index + 1}`}
                  className="space-y-3 rounded-md border border-slate-200 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900">Slide {index + 1}</span>
                    <div className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={disabled || index === 0}
                        onClick={() => move(index, index - 1)}
                      >
                        <Icon
                          name="arrowUp"
                          label={`Move slide ${index + 1} up`}
                          className="size-4"
                        />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={disabled || index === fields.length - 1}
                        onClick={() => move(index, index + 1)}
                      >
                        <Icon
                          name="arrowDown"
                          label={`Move slide ${index + 1} down`}
                          className="size-4"
                        />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        onClick={() => remove(index)}
                      >
                        <Icon name="trash" label={`Remove slide ${index + 1}`} className="size-4" />
                      </Button>
                    </div>
                  </div>
                  <Controller
                    control={control}
                    name={`slides.${index}.image`}
                    render={({ field: image }) => (
                      <ImageUploader
                        label={`Slide ${index + 1} image`}
                        value={image.value}
                        onChange={image.onChange}
                        disabled={disabled}
                        error={imageError(errors, index, image.value)}
                        hint="JPEG, PNG, WebP or AVIF, up to 5 MB."
                      />
                    )}
                  />
                  <div className="grid gap-4 md:grid-cols-2">
                    <Input
                      label="Alt text"
                      hint="What the image shows or says, for screen readers."
                      error={slideError(errors, index, 'alt')}
                      {...register(`slides.${index}.alt`)}
                    />
                    <Input
                      label="Link (optional)"
                      placeholder="/products?sort=newest"
                      hint="A page of this shop, starting with /."
                      error={slideError(errors, index, 'link')}
                      {...register(`slides.${index}.link`)}
                    />
                  </div>
                </li>
              ))}
            </ol>

            {canUpdate && fields.length < H.SLIDES_MAX && (
              <Button
                variant="secondary"
                size="sm"
                disabled={disabled}
                onClick={() => append(emptySlide)}
              >
                <Icon name="plus" className="size-4" />
                Add slide
              </Button>
            )}
          </div>
        )}
      </fieldset>
      {canUpdate && (
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={isLoading} disabled={!isDirty}>
            Save banner
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={!isDirty || isLoading}
            onClick={() => reset(toForm(hero))}
          >
            Discard changes
          </Button>
        </div>
      )}
    </form>
  );
}
