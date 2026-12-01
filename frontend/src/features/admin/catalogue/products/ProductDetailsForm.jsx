import { Controller, useForm, useWatch } from 'react-hook-form';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { PRODUCT_TYPES } from '@shop/shared/constants/catalogue';
import { productCreateBody, toSlug } from '@shop/shared/schemas/catalogue';
import Alert from '../../../../components/ui/Alert.jsx';
import Button from '../../../../components/ui/Button.jsx';
import Checkbox from '../../../../components/ui/Checkbox.jsx';
import Input from '../../../../components/ui/Input.jsx';
import Textarea from '../../../../components/ui/Textarea.jsx';
import { usePermissions } from '../../../../hooks/usePermissions.js';
import { PRODUCT_TYPE_LABELS } from '../catalogueLabels.js';
import BrandSelect from '../components/BrandSelect.jsx';
import CategorySelect from '../components/CategorySelect.jsx';
import { apiResolver } from '../forms.js';
import { productFormValues, toProductBody } from './productValues.js';

const TYPE_HINTS = {
  [PRODUCT_TYPES.SIMPLE]: 'One SKU and price (e.g. a mug).',
  [PRODUCT_TYPES.VARIABLE]: 'Options such as size or colour, one SKU per combination.',
};

/**
 * Basic information: name, slug, type, category, brand, descriptions, tags. Used to create a
 * product and on its Details tab. `typeLocked`: the type cannot change once variants exist.
 */
export default function ProductDetailsForm({
  product,
  submitLabel,
  onSubmit,
  onCancel,
  isLoading,
  formError,
  readOnly = false,
  typeLocked = false,
}) {
  const { can } = usePermissions();
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: apiResolver(productCreateBody, toProductBody),
    defaultValues: productFormValues(product),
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
            hint="Used in the product's web address. Leave empty to generate it."
            error={errors.slug?.message}
            {...register('slug')}
          />
        </div>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-stone-700">Product type</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {Object.values(PRODUCT_TYPES).map((type) => (
              <label
                key={type}
                className="flex cursor-pointer items-start gap-3 rounded-md border border-slate-200 p-3 has-checked:border-brand-600 has-checked:bg-brand-50"
              >
                <input
                  type="radio"
                  value={type}
                  disabled={typeLocked}
                  className="mt-1 accent-brand-600"
                  {...register('type')}
                />
                <span>
                  <span className="block text-sm font-medium text-slate-900">
                    {PRODUCT_TYPE_LABELS[type]}
                  </span>
                  <span className="block text-xs text-slate-600">{TYPE_HINTS[type]}</span>
                </span>
              </label>
            ))}
          </div>
          {typeLocked && (
            <p className="text-xs text-slate-500">
              The type cannot change while the product has variants.
            </p>
          )}
          {errors.type && <p className="text-sm text-red-700">{errors.type.message}</p>}
        </fieldset>
        <div className="grid gap-4 md:grid-cols-2">
          {can(PERMISSIONS.CATEGORY_READ) ? (
            <Controller
              name="categoryId"
              control={control}
              render={({ field }) => (
                <CategorySelect
                  hint="Required before publishing."
                  error={errors.categoryId?.message}
                  {...field}
                />
              )}
            />
          ) : (
            <p className="text-sm text-slate-600">
              Category: {product?.category?.name ?? 'none'} (your role cannot list categories).
            </p>
          )}
          {can(PERMISSIONS.BRAND_READ) ? (
            <Controller
              name="brandId"
              control={control}
              render={({ field }) => (
                <BrandSelect hint="Optional." error={errors.brandId?.message} {...field} />
              )}
            />
          ) : (
            <p className="text-sm text-slate-600">
              Brand: {product?.brand?.name ?? 'none'} (your role cannot list brands).
            </p>
          )}
        </div>
        <Textarea
          label="Short description"
          rows={2}
          maxLength={500}
          hint="Shown in product lists. Up to 500 characters."
          error={errors.shortDescription?.message}
          {...register('shortDescription')}
        />
        <Textarea
          label="Description"
          rows={8}
          maxLength={10_000}
          hint="Plain text, up to 10 000 characters. A blank line starts a new paragraph, a line starting with “- ” is a bullet point, and **text** is bold."
          error={errors.description?.message}
          {...register('description')}
        />
        <div className="grid gap-4 md:grid-cols-2">
          <Input
            label="Tags"
            placeholder="cotton, basics, white"
            hint="Separate with commas. Up to 20."
            error={errors.tags?.message ?? errors.tags?.find?.((e) => e)?.message}
            {...register('tags')}
          />
          <div className="pt-7">
            <Checkbox {...register('isFeatured')}>Featured product</Checkbox>
          </div>
        </div>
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
