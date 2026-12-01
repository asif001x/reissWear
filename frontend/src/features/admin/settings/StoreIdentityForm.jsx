import { Controller, useForm, useWatch } from 'react-hook-form';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { STORE_SETTINGS_LIMITS as L } from '@shop/shared/constants/settings';
import { storeSettingsInput } from '@shop/shared/schemas/settings';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Input from '../../../components/ui/Input.jsx';
import Textarea from '../../../components/ui/Textarea.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { config } from '../../../lib/config.js';
import { applyServerErrors } from '../../../lib/formErrors.js';
import { useUpdateAdminSettingsMutation } from '../api/settingsApi.js';
import ImageUploader from '../catalogue/components/ImageUploader.jsx';
import { apiResolver, changedFields } from '../catalogue/forms.js';
import { useNotify } from '../useNotify.js';

const TEXT_FIELDS = [
  'storeName',
  'description',
  'announcement',
  'footerText',
  'shippingTitle',
  'shippingText',
  'copyright',
  'supportEmail',
  'supportPhone',
  'address',
];
const FIELDS = [...TEXT_FIELDS, 'logoId'];
// API error paths are `body.store.<field>`.
const ALIASES = Object.fromEntries(FIELDS.map((f) => [`store.${f}`, f]));

const toForm = (store) => ({
  ...Object.fromEntries(TEXT_FIELDS.map((f) => [f, store[f] ?? ''])),
  logo: store.logo ?? null,
});

/** Form values → the `store` body the API validates (the same shared schema runs here). */
const toBody = (values) => ({
  ...Object.fromEntries(TEXT_FIELDS.map((f) => [f, String(values[f] ?? '').trim()])),
  logoId: values.logo?.mediaId ?? null,
});

const count = (value, max) => `${String(value ?? '').length}/${max}`;

/**
 * Store identity: site title, description, logo, header announcement, footer and contact.
 * Saves only the changed fields; the form is reset to the values the server returns.
 */
export default function StoreIdentityForm({ store }) {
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
    resolver: apiResolver(storeSettingsInput, toBody),
    defaultValues: toForm(store),
  });

  const onSubmit = async (body) => {
    const changes = changedFields(body, toBody(toForm(store)));
    if (!Object.keys(changes).length) {
      notify({ tone: 'info', message: 'Nothing to save.' });
      return;
    }
    const result = await update({ store: changes });
    if (result.error) {
      applyServerErrors(result.error, setError, FIELDS, ALIASES);
      return;
    }
    reset(toForm(result.data.store));
    notify({ tone: 'success', message: 'Store details saved. The shop shows them now.' });
  };

  const values = useWatch({ control });
  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      {error && error.code !== 'VALIDATION_ERROR' && <Alert tone="error">{error.message}</Alert>}
      <fieldset disabled={!canUpdate || isLoading} className="space-y-6">
        <div className="grid gap-4 md:grid-cols-2">
          <Input
            label="Site title (store name)"
            placeholder={config.appName}
            hint={`Header, footer and browser tab. Empty: "${config.appName}". ${count(values.storeName, L.STORE_NAME_MAX)}`}
            error={errors.storeName?.message}
            {...register('storeName')}
          />
          <Input
            label="Header announcement"
            hint={`The bar above the header. Empty: hidden. ${count(values.announcement, L.ANNOUNCEMENT_MAX)}`}
            error={errors.announcement?.message}
            {...register('announcement')}
          />
        </div>
        <Textarea
          label="Site description"
          rows={2}
          hint={`Used for search engines and link previews. ${count(values.description, L.DESCRIPTION_MAX)}`}
          error={errors.description?.message}
          {...register('description')}
        />
        <Controller
          control={control}
          name="logo"
          render={({ field }) => (
            <ImageUploader
              label="Logo"
              value={field.value}
              onChange={field.onChange}
              disabled={!canUpdate || isLoading}
              error={errors.logoId?.message}
              hint="Shown in the header and footer instead of the store name. PNG, JPEG or WebP."
            />
          )}
        />
        <div className="space-y-4 border-t border-slate-100 pt-6">
          <h3 className="text-sm font-semibold text-slate-900">Footer</h3>
          <Textarea
            label="Footer text"
            rows={3}
            hint={`A short line about the shop. ${count(values.footerText, L.FOOTER_TEXT_MAX)}`}
            error={errors.footerText?.message}
            {...register('footerText')}
          />
          <Input
            label="Shipping & returns heading"
            hint={`Footer column heading and the product page tab. ${count(values.shippingTitle, L.SHIPPING_TITLE_MAX)}`}
            error={errors.shippingTitle?.message}
            {...register('shippingTitle')}
          />
          <Textarea
            label="Shipping & returns text"
            rows={4}
            hint={`One paragraph per line. Empty: the footer column is hidden. ${count(values.shippingText, L.SHIPPING_TEXT_MAX)}`}
            error={errors.shippingText?.message}
            {...register('shippingText')}
          />
          <div className="grid gap-4 md:grid-cols-2">
            <Input
              label="Support email (optional)"
              type="email"
              error={errors.supportEmail?.message}
              {...register('supportEmail')}
            />
            <Input
              label="Support phone (optional)"
              inputMode="tel"
              error={errors.supportPhone?.message}
              {...register('supportPhone')}
            />
          </div>
          <Textarea
            label="Address (optional)"
            rows={2}
            error={errors.address?.message}
            {...register('address')}
          />
          <Input
            label="Copyright line (optional)"
            placeholder={`© ${new Date().getFullYear()} ${values.storeName || config.appName}.`}
            hint="Empty: the year and the store name."
            error={errors.copyright?.message}
            {...register('copyright')}
          />
        </div>
      </fieldset>
      {canUpdate && (
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={isLoading} disabled={!isDirty}>
            Save store details
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={!isDirty || isLoading}
            onClick={() => reset(toForm(store))}
          >
            Discard changes
          </Button>
        </div>
      )}
    </form>
  );
}
