import { useId } from 'react';
import { useForm } from 'react-hook-form';
import { PRODUCT_TYPES, VARIANT_STATUSES } from '@shop/shared/constants/catalogue';
import { variantCreateBody } from '@shop/shared/schemas/catalogue';
import Alert from '../../../../components/ui/Alert.jsx';
import Button from '../../../../components/ui/Button.jsx';
import Dialog from '../../../../components/ui/Dialog.jsx';
import Input from '../../../../components/ui/Input.jsx';
import Select from '../../../../components/ui/Select.jsx';
import { VARIANT_STATUS_LABELS } from '../catalogueLabels.js';
import { moneyLabel } from '../money.js';
import { apiResolver } from '../forms.js';
import { toVariantBody, variantFormValues } from './productValues.js';

/**
 * Add or edit one variant. Prices are typed in the store currency, BDT ("1250.50") and sent as minor
 * units. Stock is not editable here: opening stock is offered when adding (if the user may
 * adjust inventory); later changes are inventory adjustments.
 */
export default function VariantDialog({
  open,
  onClose,
  product,
  variant,
  canSetStock,
  onSubmit,
  isLoading,
  formError,
}) {
  const formId = useId();
  const isNew = !variant;
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: apiResolver(variantCreateBody, (values) => toVariantBody(values, product)),
    defaultValues: variantFormValues(variant, product),
  });
  const optionError = errors.optionValues?.message ?? errors.optionValues?.root?.message;

  return (
    <Dialog
      open={open}
      onClose={isLoading ? () => {} : onClose}
      title={isNew ? 'Add variant' : `Edit variant ${variant.sku}`}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isLoading}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={isLoading}>
            {isNew ? 'Add variant' : 'Save variant'}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={handleSubmit((body) => onSubmit(body, setError))}
        className="space-y-4"
      >
        {formError && <Alert tone="error">{formError.message}</Alert>}
        {product.type === PRODUCT_TYPES.VARIABLE && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-slate-900">Options</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {product.options.map((option) => (
                <Select
                  key={option.name}
                  label={option.name}
                  error={errors.optionValues?.[option.name]?.message}
                  {...register(`optionValues.${option.name}`)}
                >
                  <option value="">Choose…</option>
                  {option.values.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </Select>
              ))}
            </div>
            {optionError && <p className="text-sm text-red-700">{optionError}</p>}
          </fieldset>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="SKU"
            placeholder="TEE-WHITE-M"
            autoCapitalize="characters"
            error={errors.sku?.message}
            {...register('sku')}
          />
          <Select label="Status" error={errors.status?.message} {...register('status')}>
            {Object.values(VARIANT_STATUSES).map((status) => (
              <option key={status} value={status}>
                {VARIANT_STATUS_LABELS[status]}
              </option>
            ))}
          </Select>
          <Input
            label={moneyLabel('Price')}
            inputMode="decimal"
            placeholder="1250"
            error={errors.price?.message}
            {...register('price')}
          />
          <Input
            label={moneyLabel('Compare-at price')}
            inputMode="decimal"
            placeholder="Optional"
            hint="The original price, shown crossed out. Must be higher than the price."
            error={errors.compareAtPrice?.message}
            {...register('compareAtPrice')}
          />
          <Input
            label={moneyLabel('Cost price')}
            inputMode="decimal"
            placeholder="Optional"
            hint="Admin only, never shown in the shop."
            error={errors.costPrice?.message}
            {...register('costPrice')}
          />
          <Input
            label="Low-stock threshold"
            type="number"
            inputMode="numeric"
            min={0}
            placeholder="Default (5)"
            error={errors.lowStockThreshold?.message}
            {...register('lowStockThreshold')}
          />
          {product.images.length > 0 && (
            <Select label="Image" error={errors.imageId?.message} {...register('imageId')}>
              <option value="">Product's main image</option>
              {product.images.map((image, index) => (
                <option key={image.id} value={image.id}>
                  {`Image ${index + 1}${image.alt ? `: ${image.alt}` : ''}`}
                </option>
              ))}
            </Select>
          )}
          {isNew && canSetStock && (
            <Input
              label="Opening stock"
              type="number"
              inputMode="numeric"
              min={0}
              placeholder="0"
              hint="Recorded in the stock history."
              error={errors.initialStock?.message}
              {...register('initialStock')}
            />
          )}
        </div>
      </form>
    </Dialog>
  );
}
