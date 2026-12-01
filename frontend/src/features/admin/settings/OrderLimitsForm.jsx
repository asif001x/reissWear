import { useForm, useWatch } from 'react-hook-form';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { ORDER_LIMIT_MODES as M, ORDER_LIMITS_BOUNDS as B } from '@shop/shared/constants/settings';
import { orderLimitsSettings } from '@shop/shared/schemas/settings';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Checkbox from '../../../components/ui/Checkbox.jsx';
import Input from '../../../components/ui/Input.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { cn } from '../../../lib/cn.js';
import { applyServerErrors } from '../../../lib/formErrors.js';
import { useUpdateAdminSettingsMutation } from '../api/settingsApi.js';
import { apiResolver, changedFields } from '../catalogue/forms.js';
import { useNotify } from '../useNotify.js';

const FIELDS = ['enabled', 'maxOrders', 'windowHours', 'mode'];
const ALIASES = Object.fromEntries(FIELDS.map((f) => [`orderLimits.${f}`, f]));

const MODES = [
  {
    value: M.DEVICE,
    label: 'Browser (recommended)',
    text: 'Counts orders from each browser or phone. Customers who share an internet connection (mobile data, office Wi-Fi) are not affected by each other. Clearing cookies resets it.',
  },
  {
    value: M.IP,
    label: 'IP address',
    text: 'Counts every order from one internet connection. Stricter, but many customers on the same mobile network or Wi-Fi may share an IP address and block each other.',
  },
  {
    value: M.BOTH,
    label: 'Browser and IP address',
    text: 'Refuses an order when either the browser or the IP address has reached the limit. The strictest choice.',
  },
];

const toForm = (value) => ({
  enabled: Boolean(value.enabled),
  maxOrders: String(value.maxOrders),
  windowHours: String(value.windowHours),
  mode: value.mode,
});

const toNumber = (v) => (String(v ?? '').trim() === '' ? Number.NaN : Number(v));
const toBody = (values) => ({
  enabled: Boolean(values.enabled),
  maxOrders: toNumber(values.maxOrders),
  windowHours: toNumber(values.windowHours),
  mode: values.mode,
});

/**
 * Order limit: at most N orders per browser and/or IP address in a rolling window, for guest
 * and account orders. The API enforces it (429 with when to try again); this form only edits
 * the setting. Saves only what changed.
 */
export default function OrderLimitsForm({ orderLimits }) {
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
    resolver: apiResolver(orderLimitsSettings, toBody),
    defaultValues: toForm(orderLimits),
  });
  const [mode, maxOrders, windowHours] = useWatch({
    control,
    name: ['mode', 'maxOrders', 'windowHours'],
  });

  const onSubmit = async (body) => {
    const changes = changedFields(body, toBody(toForm(orderLimits)));
    if (!Object.keys(changes).length) {
      notify({ tone: 'info', message: 'Nothing to save.' });
      return;
    }
    const result = await update({ orderLimits: changes });
    if (result.error) {
      applyServerErrors(result.error, setError, FIELDS, ALIASES);
      return;
    }
    reset(toForm(result.data.orderLimits));
    notify({ tone: 'success', message: 'Order limit saved. It applies to the next order.' });
  };

  const summary = MODES.find((m) => m.value === mode)?.label.replace(' (recommended)', '');

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      {error && error.code !== 'VALIDATION_ERROR' && <Alert tone="error">{error.message}</Alert>}
      <fieldset disabled={!canUpdate || isLoading} className="space-y-5">
        <Checkbox error={errors.enabled?.message} {...register('enabled')}>
          Limit how many orders one customer can place (guest and account orders)
        </Checkbox>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Maximum orders"
            type="number"
            inputMode="numeric"
            min={B.MAX_ORDERS_MIN}
            max={B.MAX_ORDERS_MAX}
            step={1}
            hint={`${B.MAX_ORDERS_MIN}–${B.MAX_ORDERS_MAX} orders.`}
            error={errors.maxOrders?.message}
            {...register('maxOrders')}
          />
          <Input
            label="Time window (hours)"
            type="number"
            inputMode="numeric"
            min={B.WINDOW_HOURS_MIN}
            max={B.WINDOW_HOURS_MAX}
            step={1}
            hint={`${B.WINDOW_HOURS_MIN}–${B.WINDOW_HOURS_MAX} hours (a rolling window: the last N hours).`}
            error={errors.windowHours?.message}
            {...register('windowHours')}
          />
        </div>
        <div role="radiogroup" aria-labelledby="order-limit-mode" className="space-y-2">
          <p id="order-limit-mode" className="text-sm font-medium text-slate-700">
            Count orders by
          </p>
          <div className="grid gap-3 md:grid-cols-3">
            {MODES.map((m) => (
              <label
                key={m.value}
                className={cn(
                  'flex cursor-pointer gap-3 rounded-lg border p-3 text-sm',
                  mode === m.value ? 'border-slate-900 bg-slate-50' : 'border-slate-200',
                )}
              >
                <input type="radio" value={m.value} className="mt-1" {...register('mode')} />
                <span className="space-y-1">
                  <span className="block font-medium text-slate-900">{m.label}</span>
                  <span className="block text-xs text-slate-600">{m.text}</span>
                </span>
              </label>
            ))}
          </div>
          {errors.mode?.message && <p className="text-sm text-red-700">{errors.mode.message}</p>}
        </div>
        <p className="rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-700">
          Customers can place at most <strong>{maxOrders || '–'}</strong> order(s) in{' '}
          <strong>{windowHours || '–'}</strong> hour(s) per <strong>{summary}</strong>. When they
          reach it, checkout tells them when they can order again. Orders that were refused or
          failed do not count.
        </p>
      </fieldset>
      {canUpdate && (
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={isLoading} disabled={!isDirty}>
            Save order limit
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={!isDirty || isLoading}
            onClick={() => reset(toForm(orderLimits))}
          >
            Discard changes
          </Button>
        </div>
      )}
    </form>
  );
}
