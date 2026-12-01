import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { HOME_NEWSLETTER_LIMITS as N } from '@shop/shared/constants/settings';
import { homeNewsletterInput } from '@shop/shared/schemas/settings';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Checkbox from '../../../components/ui/Checkbox.jsx';
import Input from '../../../components/ui/Input.jsx';
import Textarea from '../../../components/ui/Textarea.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { applyServerErrors } from '../../../lib/formErrors.js';
import { useUpdateAdminSettingsMutation } from '../api/settingsApi.js';
import { apiResolver, changedFields } from '../catalogue/forms.js';
import { useNotify } from '../useNotify.js';

const TEXT_FIELDS = ['title', 'body', 'buttonLabel'];
const FIELDS = ['enabled', ...TEXT_FIELDS];
const ALIASES = Object.fromEntries(FIELDS.map((f) => [`homeNewsletter.${f}`, f]));

const toForm = (newsletter) => ({
  ...Object.fromEntries(TEXT_FIELDS.map((f) => [f, newsletter[f] ?? ''])),
  enabled: Boolean(newsletter.enabled),
});

const toBody = (values) => ({
  ...Object.fromEntries(TEXT_FIELDS.map((f) => [f, String(values[f] ?? '').trim()])),
  enabled: Boolean(values.enabled),
});

/**
 * Home page newsletter sign-up: shown or hidden (hidden also stops new sign-ups) and its text.
 * The addresses are listed in /admin/newsletter.
 */
export default function HomeNewsletterForm({ newsletter }) {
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
    resolver: apiResolver(homeNewsletterInput, toBody),
    defaultValues: toForm(newsletter),
  });

  const onSubmit = async (body) => {
    const changes = changedFields(body, toBody(toForm(newsletter)));
    if (!Object.keys(changes).length) {
      notify({ tone: 'info', message: 'Nothing to save.' });
      return;
    }
    const result = await update({ homeNewsletter: changes });
    if (result.error) {
      applyServerErrors(result.error, setError, FIELDS, ALIASES);
      return;
    }
    reset(toForm(result.data.homeNewsletter));
    notify({ tone: 'success', message: 'Newsletter sign-up saved. The shop shows it now.' });
  };

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      {error && error.code !== 'VALIDATION_ERROR' && <Alert tone="error">{error.message}</Alert>}
      <fieldset disabled={!canUpdate || isLoading} className="space-y-4">
        <Checkbox error={errors.enabled?.message} {...register('enabled')}>
          Show the newsletter sign-up on the home page (when hidden, no new sign-ups are accepted)
        </Checkbox>
        <div className="grid gap-4 md:grid-cols-2">
          <Input
            label="Newsletter heading"
            hint={`At most ${N.TITLE_MAX} characters.`}
            error={errors.title?.message}
            {...register('title')}
          />
          <Input
            label="Newsletter button text"
            hint={`At most ${N.BUTTON_LABEL_MAX} characters.`}
            error={errors.buttonLabel?.message}
            {...register('buttonLabel')}
          />
        </div>
        <Textarea
          label="Newsletter text (optional)"
          rows={2}
          hint={`At most ${N.BODY_MAX} characters.`}
          error={errors.body?.message}
          {...register('body')}
        />
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        {canUpdate && (
          <>
            <Button type="submit" loading={isLoading} disabled={!isDirty}>
              Save newsletter sign-up
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={!isDirty || isLoading}
              onClick={() => reset(toForm(newsletter))}
            >
              Discard changes
            </Button>
          </>
        )}
        {can(PERMISSIONS.CUSTOMER_READ) && (
          <Link
            to="/admin/newsletter"
            className="text-sm font-medium text-brand-700 hover:underline"
          >
            View subscribers
          </Link>
        )}
      </div>
    </form>
  );
}
