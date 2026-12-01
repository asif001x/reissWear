import { Controller, useForm, useWatch } from 'react-hook-form';
import { CATALOGUE_STATUSES } from '@shop/shared/constants/catalogue';
import { categoryCreateBody, toSlug } from '@shop/shared/schemas/catalogue';
import Alert from '../../../../components/ui/Alert.jsx';
import Button from '../../../../components/ui/Button.jsx';
import Input from '../../../../components/ui/Input.jsx';
import Select from '../../../../components/ui/Select.jsx';
import Textarea from '../../../../components/ui/Textarea.jsx';
import { CATALOGUE_STATUS_LABELS, MAX_CATEGORY_LEVEL } from '../catalogueLabels.js';
import CategorySelect from '../components/CategorySelect.jsx';
import ImageUploader from '../components/ImageUploader.jsx';
import SeoFields from '../components/SeoFields.jsx';
import { apiResolver } from '../forms.js';
import { categoryFormValues, toCategoryBody } from './categoryValues.js';

/**
 * Create and edit form. `onSubmit(body, setError)`; server field errors are mapped by the page.
 * `readOnly` shows the values without editing (staff with `category:read` only).
 */
export default function CategoryForm({
  category,
  defaultParentId = '',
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
    resolver: apiResolver(categoryCreateBody, toCategoryBody),
    defaultValues: categoryFormValues(category, defaultParentId),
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
            hint="Used in the shop's web address. Leave empty to generate it from the name."
            error={errors.slug?.message}
            {...register('slug')}
          />
          <Controller
            name="parentId"
            control={control}
            render={({ field }) => (
              <CategorySelect
                label="Parent category"
                noneLabel="None (top level)"
                excludeId={category?.id}
                maxLevel={MAX_CATEGORY_LEVEL - 1}
                hint={`Categories can be nested up to ${MAX_CATEGORY_LEVEL + 1} levels.`}
                error={errors.parentId?.message}
                {...field}
              />
            )}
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
              hint={category ? undefined : 'Empty: after the last one.'}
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
          name="image"
          control={control}
          render={({ field }) => (
            <ImageUploader
              label="Category image"
              value={field.value}
              onChange={field.onChange}
              disabled={readOnly}
              error={errors.imageId?.message}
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
