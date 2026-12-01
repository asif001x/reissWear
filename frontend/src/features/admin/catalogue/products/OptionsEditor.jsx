import { useFieldArray, useForm } from 'react-hook-form';
import { z } from 'zod';
import { CATALOGUE_LIMITS } from '@shop/shared/constants/catalogue';
import { productOptions } from '@shop/shared/schemas/catalogue';
import Alert from '../../../../components/ui/Alert.jsx';
import Button from '../../../../components/ui/Button.jsx';
import Icon from '../../../../components/ui/Icon.jsx';
import Input from '../../../../components/ui/Input.jsx';
import { apiResolver } from '../forms.js';
import { optionsFormValues, toOptionsBody } from './productValues.js';

const schema = z.strictObject({ options: productOptions });

/**
 * Options of a variable product (e.g. Size: S, M, L). Every variant picks one value per option.
 * The API refuses a change that would leave an existing variant with a value that no longer
 * exists (OPTIONS_IN_USE); those problems are listed here.
 */
export default function OptionsEditor({ product, onSave, isLoading, error, readOnly }) {
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isDirty },
  } = useForm({
    resolver: apiResolver(schema, toOptionsBody),
    defaultValues: optionsFormValues(product),
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'options' });

  return (
    <form noValidate onSubmit={handleSubmit(onSave)} className="space-y-4">
      {error && (
        <Alert tone="error">
          <p>{error.message}</p>
          {Array.isArray(error.details) && error.details.length > 0 && (
            <ul className="mt-2 list-disc pl-5">
              {error.details.map((d) => (
                <li key={d.message}>{d.message}</li>
              ))}
            </ul>
          )}
        </Alert>
      )}
      {errors.options?.message && <p className="text-sm text-red-700">{errors.options.message}</p>}
      {fields.length === 0 && (
        <p className="text-sm text-slate-600">
          No options yet. Add one (e.g. Size) before adding variants.
        </p>
      )}
      <fieldset disabled={readOnly || isLoading} className="space-y-3">
        {fields.map((field, index) => (
          <div
            key={field.id}
            className="grid items-start gap-3 rounded-md border border-slate-200 p-3 sm:grid-cols-[12rem_1fr_auto]"
          >
            <Input
              label={`Option ${index + 1} name`}
              placeholder="Size"
              error={errors.options?.[index]?.name?.message}
              {...register(`options.${index}.name`)}
            />
            <Input
              label="Values"
              placeholder="S, M, L"
              hint="Separate with commas."
              error={
                errors.options?.[index]?.values?.message ??
                errors.options?.[index]?.values?.find?.((e) => e)?.message
              }
              {...register(`options.${index}.values`)}
            />
            {!readOnly && (
              <Button
                variant="ghost"
                size="sm"
                className="sm:mt-6"
                onClick={() => remove(index)}
                aria-label={`Remove option ${index + 1}`}
              >
                <Icon name="trash" className="size-4" />
              </Button>
            )}
          </div>
        ))}
      </fieldset>
      {!readOnly && (
        <div className="flex flex-wrap justify-between gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={fields.length >= CATALOGUE_LIMITS.PRODUCT_MAX_OPTIONS}
            onClick={() => append({ name: '', values: '' })}
          >
            <Icon name="plus" className="size-4" />
            Add option
          </Button>
          <Button type="submit" size="sm" loading={isLoading} disabled={!isDirty}>
            Save options
          </Button>
        </div>
      )}
    </form>
  );
}
