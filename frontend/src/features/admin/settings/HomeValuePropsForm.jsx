import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { HOME_VALUE_PROPS_LIMITS as V, VALUE_PROP_ICONS } from '@shop/shared/constants/settings';
import { homeValuePropsInput } from '@shop/shared/schemas/settings';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Checkbox from '../../../components/ui/Checkbox.jsx';
import Icon from '../../../components/ui/Icon.jsx';
import Input from '../../../components/ui/Input.jsx';
import Select from '../../../components/ui/Select.jsx';
import Textarea from '../../../components/ui/Textarea.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { applyServerErrors } from '../../../lib/formErrors.js';
import { useUpdateAdminSettingsMutation } from '../api/settingsApi.js';
import { apiResolver, changedFields } from '../catalogue/forms.js';
import { useNotify } from '../useNotify.js';

const ICON_LABELS = {
  truck: 'Delivery truck',
  returns: 'Returns arrow',
  leaf: 'Leaf',
  shield: 'Shield',
  card: 'Card / payment',
  bag: 'Shopping bag',
  box: 'Box / package',
  tag: 'Price tag',
  star: 'Star',
  check: 'Check mark',
  mail: 'Envelope',
  home: 'Home',
  user: 'Person',
  layers: 'Layers',
};

const FIELDS = ['enabled', 'items'];
const ALIASES = { 'homeValueProps.enabled': 'enabled', 'homeValueProps.items': 'items' };
const emptyItem = { icon: VALUE_PROP_ICONS[0], title: '', body: '' };

const toForm = (value) => ({
  enabled: Boolean(value.enabled),
  items: value.items.map(({ icon, title, body }) => ({ icon, title, body })),
});

const toBody = (values) => ({
  enabled: Boolean(values.enabled),
  items: values.items.map((item) => ({
    icon: item.icon,
    title: String(item.title ?? '').trim(),
    body: String(item.body ?? '').trim(),
  })),
});

const itemError = (errors, index, field) => errors.items?.[index]?.[field]?.message;

/**
 * Home page "why shop with us" strip: shown or hidden and up to 4 items (an icon from a fixed
 * list, a title and a short text), in the order shown. Saves only what changed.
 */
export default function HomeValuePropsForm({ valueProps }) {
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
    resolver: apiResolver(homeValuePropsInput, toBody),
    defaultValues: toForm(valueProps),
  });
  const { fields, append, remove, move } = useFieldArray({ control, name: 'items' });
  const icons = useWatch({ control, name: 'items' });
  const disabled = !canUpdate || isLoading;

  const onSubmit = async (body) => {
    const changes = changedFields(body, toBody(toForm(valueProps)));
    if (!Object.keys(changes).length) {
      notify({ tone: 'info', message: 'Nothing to save.' });
      return;
    }
    const result = await update({ homeValueProps: changes });
    if (result.error) {
      applyServerErrors(result.error, setError, FIELDS, ALIASES);
      return;
    }
    reset(toForm(result.data.homeValueProps));
    notify({ tone: 'success', message: '"Why shop with us" saved. The shop shows it now.' });
  };

  const listError = errors.items?.message ?? errors.items?.root?.message;

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      {error && error.code !== 'VALIDATION_ERROR' && <Alert tone="error">{error.message}</Alert>}
      <fieldset disabled={disabled} className="space-y-4">
        <Checkbox error={errors.enabled?.message} {...register('enabled')}>
          Show &quot;Why shop with us&quot; on the home page
        </Checkbox>
        <p className="text-xs text-slate-500">
          Items ({fields.length}/{V.ITEMS_MAX}), shown in this order. Plain text only; with no items
          the section is hidden.
        </p>
        {listError && (
          <p role="alert" className="text-sm text-red-700">
            {listError}
          </p>
        )}
        <ol className="space-y-4">
          {fields.map((field, index) => (
            <li
              key={field.id}
              aria-label={`Item ${index + 1}`}
              className="space-y-3 rounded-md border border-slate-200 p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-medium text-slate-900">
                  <Icon name={icons?.[index]?.icon ?? 'check'} className="size-5 text-brand-600" />
                  Item {index + 1}
                </span>
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={disabled || index === 0}
                    onClick={() => move(index, index - 1)}
                  >
                    <Icon name="arrowUp" label={`Move item ${index + 1} up`} className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={disabled || index === fields.length - 1}
                    onClick={() => move(index, index + 1)}
                  >
                    <Icon
                      name="arrowDown"
                      label={`Move item ${index + 1} down`}
                      className="size-4"
                    />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    onClick={() => remove(index)}
                  >
                    <Icon name="trash" label={`Remove item ${index + 1}`} className="size-4" />
                  </Button>
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <Select
                  label={`Item ${index + 1} icon`}
                  error={itemError(errors, index, 'icon')}
                  {...register(`items.${index}.icon`)}
                >
                  {VALUE_PROP_ICONS.map((icon) => (
                    <option key={icon} value={icon}>
                      {ICON_LABELS[icon] ?? icon}
                    </option>
                  ))}
                </Select>
                <Input
                  label={`Item ${index + 1} title`}
                  hint={`At most ${V.TITLE_MAX} characters.`}
                  error={itemError(errors, index, 'title')}
                  {...register(`items.${index}.title`)}
                />
              </div>
              <Textarea
                label={`Item ${index + 1} text (optional)`}
                rows={2}
                hint={`At most ${V.BODY_MAX} characters.`}
                error={itemError(errors, index, 'body')}
                {...register(`items.${index}.body`)}
              />
            </li>
          ))}
        </ol>
        {canUpdate && fields.length < V.ITEMS_MAX && (
          <Button
            variant="secondary"
            size="sm"
            disabled={disabled}
            onClick={() => append(emptyItem)}
          >
            <Icon name="plus" className="size-4" />
            Add item
          </Button>
        )}
      </fieldset>
      {canUpdate && (
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={isLoading} disabled={!isDirty}>
            Save &quot;Why shop with us&quot;
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={!isDirty || isLoading}
            onClick={() => reset(toForm(valueProps))}
          >
            Discard changes
          </Button>
        </div>
      )}
    </form>
  );
}
