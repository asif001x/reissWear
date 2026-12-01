import { Controller, useForm, useWatch } from 'react-hook-form';
import { CATALOGUE_STATUSES } from '@shop/shared/constants/catalogue';
import { brandCreateBody, toSlug } from '@shop/shared/schemas/catalogue';
import Alert from '../../../../components/ui/Alert.jsx';
import Button from '../../../../components/ui/Button.jsx';
import Input from '../../../../components/ui/Input.jsx';
import Select from '../../../../components/ui/Select.jsx';
import Textarea from '../../../../components/ui/Textarea.jsx';
import { CATALOGUE_STATUS_LABELS } from '../catalogueLabels.js';
import ImageUploader from '../components/ImageUploader.jsx';
import SeoFields from '../components/SeoFields.jsx';
import { apiResolver } from '../forms.js';
import { brandFormValues, toBrandBody } from './brandValues.js';

/** Create and edit form, validated with the shared `brandCreateBody`. */
export default function BrandForm({
  brand,
  submitLabel,
  onSubmit,
  onCancel,
  isLoading,
  formError,
  readOnly = false,
}) {
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: apiResolver(brandCreateBody, toBrandBody),
    defaultValues: brandFormValues(brand),
  });
  const name = useWatch({ control, name: 'name' });

  return (
    <form
      noValidate
      onSubmit={handleSubmit((body) => onSubmit(body, setError))}
      className="space-y-6"
    >
      {formError && <Alert tone="error">{formError.message}</Alert>}
      <fieldset disabled={readOnly || isLoading} className="space-y-6">
        <div className="grid gap-4 md:grid-cols-2">
          <Input label="Name" error={errors.name?.message} {...register('name')} />
          <Input
            label="Slug"
            placeholder={toSlug(name ?? '') || 'generated-from-the-name'}
            hint="Leave empty to generate it from the name."
            error={errors.slug?.message}
            {...register('slug')}
          />
          <Input
            label="Website"
            type="url"
            inputMode="url"
            placeholder="https://"
            hint="Optional. Must start with https:// or http://."
            error={errors.website?.message}
            {...register('website')}
          />
          <div className="grid grid-cols-2 gap-4">
            <Select label="Status" error={errors.status?.message} {...register('status')}>
              {Object.values(CATALOGUE_STATUSES).map((status) => (
                <option key={status} value={status}>
                  {CATALOGUE_STATUS_LABELS[status]}
                </option>
              ))}
            </Select>
            <Input
              label="Position"
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              error={errors.sortOrder?.message}
              {...register('sortOrder')}
            />
          </div>
        </div>
        <Textarea
          label="Description"
          rows={4}
          maxLength={2000}
          hint="Plain text, up to 2000 characters."
          error={errors.description?.message}
          {...register('description')}
        />
        <Controller
          name="logo"
          control={control}
          render={({ field }) => (
            <ImageUploader
              label="Logo"
              value={field.value}
              onChange={field.onChange}
              disabled={readOnly}
              error={errors.logoId?.message}
            />
          )}
        />
        <SeoFields register={register} errors={errors} titlePlaceholder={name} />
      </fieldset>
      {!readOnly && (
        <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:justify-end">
          {onCancel && (
            <Button variant="secondary" onClick={onCancel}>
              Cancel
            </Button>
          )}
          <Button type="submit" loading={isLoading}>
            {submitLabel}
          </Button>
        </div>
      )}
    </form>
  );
}
