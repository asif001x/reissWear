import { PERMISSIONS } from '@shop/shared/constants/permissions';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { config } from '../../../lib/config.js';
import {
  useGetSteadfastStatusQuery,
  useUpdateAdminSettingsMutation,
  useVerifySteadfastMutation,
} from '../api/settingsApi.js';
import { Pill } from '../components/AdminStatusBadge.jsx';
import { AdminErrorState, AdminLoadingState } from '../components/AdminStates.jsx';
import DetailList from '../components/DetailList.jsx';
import { Time } from '../format.jsx';
import { useNotify } from '../useNotify.js';
import Switch from './Switch.jsx';

const yesNo = (value, yes = 'Yes', no = 'No') => (
  <Pill tone={value ? 'green' : 'slate'}>{value ? yes : no}</Pill>
);

/** Where Steadfast should send its webhook: the API's public address + the webhook path. */
function webhookUrl(path) {
  const api = config.apiUrl.startsWith('http')
    ? new URL(config.apiUrl).origin
    : window.location.origin;
  return `${api}${path}`;
}

/**
 * Steadfast courier: ON/OFF, whether the server has the credentials and the webhook token
 * (never the values), a connection check (balance), and how to set up the webhook. The API
 * credentials are backend environment variables only.
 */
export default function SteadfastSettings() {
  const notify = useNotify();
  const { can } = usePermissions();
  const canUpdate = can(PERMISSIONS.SETTINGS_UPDATE);
  const { data, error, isLoading, refetch } = useGetSteadfastStatusQuery();
  const [update, updateState] = useUpdateAdminSettingsMutation();
  const [verify, verifyState] = useVerifySteadfastMutation();

  if (isLoading) return <AdminLoadingState label="Loading Steadfast settings…" />;
  if (error) {
    return (
      <AdminErrorState
        title="Could not load the Steadfast settings"
        error={error}
        onRetry={refetch}
      />
    );
  }

  const toggle = async () => {
    const result = await update({ steadfast: { enabled: !data.enabled } });
    if (!result.error) {
      notify({
        tone: 'success',
        message: `Steadfast is now ${result.data.steadfast.enabled ? 'ON' : 'OFF'}.`,
      });
    }
  };
  const check = verifyState.data?.lastCheck ?? data.lastCheck;
  const balance = verifyState.data?.balance;

  return (
    <div className="space-y-5 text-sm">
      {updateState.error && <Alert tone="error">{updateState.error.message}</Alert>}
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h3 id="steadfast-switch" className="font-medium text-slate-900">
            Send orders with Steadfast
          </h3>
          <p id="steadfast-switch-help" className="text-slate-600">
            When on, staff with order permissions can send confirmed orders to Steadfast, one by one
            or in bulk. Parcels already sent keep syncing their status when it is off.
          </p>
        </div>
        <Switch
          checked={data.enabled}
          disabled={!canUpdate || updateState.isLoading}
          onClick={toggle}
          labelledBy="steadfast-switch"
          describedBy="steadfast-switch-help"
        />
      </div>

      {!data.configured && (
        <Alert tone="warning" title="Not configured on the server">
          Set STEADFAST_API_KEY and STEADFAST_SECRET_KEY in the backend environment (from your
          Steadfast merchant panel), then restart the API. They are never stored in the database or
          shown here.
        </Alert>
      )}

      <DetailList
        items={[
          { label: 'API credentials', value: yesNo(data.configured, 'Set on server', 'Missing') },
          {
            label: 'Webhook token',
            value: yesNo(data.webhookConfigured, 'Set on server', 'Missing'),
          },
          {
            label: 'Customer tracking link',
            value: yesNo(data.trackingLinks, 'On', 'Off (tracking code only)'),
          },
          { label: 'API address', value: <code className="text-xs">{data.baseUrl}</code> },
          {
            label: 'Connection',
            value: check ? (
              <span className="space-x-2">
                {yesNo(check.ok, 'Connected', 'Failed')}
                <span className="text-slate-600">{check.message}</span>
                <span className="text-xs text-slate-500">
                  (checked <Time value={check.at} />)
                </span>
              </span>
            ) : (
              'Not checked yet'
            ),
          },
          ...(typeof balance === 'number'
            ? [{ label: 'Steadfast balance', value: `৳${balance.toLocaleString('en-US')}` }]
            : []),
        ]}
      />
      {verifyState.error && <Alert tone="error">{verifyState.error.message}</Alert>}
      {canUpdate && (
        <Button
          variant="secondary"
          loading={verifyState.isLoading}
          disabled={!data.configured}
          onClick={() => verify()}
        >
          Check connection
        </Button>
      )}

      <div className="space-y-2 rounded-md bg-slate-50 p-4 text-slate-700">
        <p className="font-medium text-slate-900">Webhook (automatic status updates)</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            Set STEADFAST_WEBHOOK_TOKEN in the backend environment to a long random value (`openssl
            rand -hex 32`) and restart the API.
          </li>
          <li>
            In the Steadfast merchant panel, set the webhook (callback) URL to{' '}
            <code className="text-xs break-all">{webhookUrl(data.webhookPath)}</code> (your API’s
            public HTTPS address) and the same token as the Bearer / auth token.
          </li>
          <li>
            Each notification only tells the shop which parcel changed; the status is then read from
            Steadfast’s status API. Use “Refresh status” on an order if an update is missed.
          </li>
        </ol>
      </div>
    </div>
  );
}
