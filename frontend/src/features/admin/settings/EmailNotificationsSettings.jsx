import { useState } from 'react';
import {
  DEFAULT_EMAIL_NOTIFICATIONS,
  OPTIONAL_EMAIL_NOTIFICATION_FIELDS,
} from '@shop/shared/constants/emailNotifications';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import Alert from '../../../components/ui/Alert.jsx';
import ConfirmDialog from '../../../components/ui/ConfirmDialog.jsx';
import Icon from '../../../components/ui/Icon.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { useUpdateEmailNotificationsMutation } from '../api/settingsApi.js';
import { Pill } from '../components/AdminStatusBadge.jsx';
import { useNotify } from '../useNotify.js';
import Switch from './Switch.jsx';

// What each optional email is, and what switching it off means (shown before it happens).
const OPTIONAL = {
  welcome: {
    name: 'Account welcome',
    description:
      'Sent once to a new customer when their account is ready: at registration, or after they confirm their email while verification is required.',
    whenOff:
      'New customers will not receive a welcome email. Nothing else about registration changes.',
  },
  staffInvitation: {
    name: 'Staff invitation',
    description:
      'The email with the link a new staff member uses to set their password and join the admin.',
    whenOff:
      'Staff cannot be invited, and invitations cannot be resent, while this is off: the email is the only way the link reaches them. Invitations already sent keep working.',
  },
  orderPlaced: {
    name: 'Order placed confirmation',
    description:
      'Order number, items, quantities, prices, delivery charge, total, payment method and status, with a link to the order. Guests receive it only if they gave an email.',
    whenOff: 'Customers will not receive an email when they place an order.',
  },
  orderDelivered: {
    name: 'Order delivered notification',
    description:
      'Sent once when an order is marked delivered, with a link to the order and your support contacts.',
    whenOff: 'Customers will not be told by email when their order is delivered.',
  },
};

const MANDATORY = [
  {
    key: 'email_verification',
    name: 'Email verification',
    description: 'The link that confirms a customer’s email address.',
  },
  {
    key: 'password_reset',
    name: 'Forgot password',
    description: 'The single-use link to choose a new password.',
  },
  {
    key: 'password_reset_confirmation',
    name: 'Password reset confirmation',
    description:
      'Tells the account owner their password was changed, so an unexpected reset is noticed.',
  },
  {
    key: 'account_exists',
    name: 'Existing account notice',
    description:
      'Sent instead of a new account when someone registers with an email that already has one.',
  },
];

const dateTime = (iso) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );

function OptionalEmail({ field, value, canManage, saving, onToggle }) {
  const info = OPTIONAL[field];
  const labelId = `email-notification-${field}-label`;
  const descriptionId = `email-notification-${field}-description`;
  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 space-y-1 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <h4 id={labelId} className="font-medium text-slate-900">
            {info.name}
          </h4>
          <Pill tone={value ? 'green' : 'slate'}>{value ? 'ON' : 'OFF'}</Pill>
        </div>
        <p id={descriptionId} className="text-slate-600">
          {info.description}
        </p>
      </div>
      <Switch
        checked={value}
        disabled={!canManage || saving}
        onClick={() => onToggle(field, !value)}
        labelledBy={labelId}
        describedBy={descriptionId}
      />
    </li>
  );
}

/**
 * Settings → Email notifications. Optional emails have an ON/OFF switch (Super Admin only;
 * the API enforces it); turning one off asks first. Security emails are listed as always on,
 * with no switch. The switches always show the value the API returned.
 */
export default function EmailNotificationsSettings({ value, delivery }) {
  const notify = useNotify();
  const { can } = usePermissions();
  const canManage = can(PERMISSIONS.EMAIL_NOTIFICATIONS_MANAGE);
  const [pending, setPending] = useState(null); // { field, next } waiting for confirmation
  const [update, { isLoading, error, reset }] = useUpdateEmailNotificationsMutation();
  const current = { ...DEFAULT_EMAIL_NOTIFICATIONS, ...value };

  const save = async (field, next) => {
    const result = await update({ [field]: next });
    if (result.error) {
      if (!pending) notify({ tone: 'error', message: result.error.message ?? 'Could not save.' });
      return; // shown in the dialog (turning off) or as a message; the switch keeps its value
    }
    setPending(null);
    const saved = result.data.emailNotifications?.[field];
    notify({
      tone: 'success',
      message: `${OPTIONAL[field].name} emails are now ${saved ? 'ON' : 'OFF'}.`,
    });
  };

  const toggle = (field, next) => {
    if (next) {
      save(field, true); // turning on needs no warning
      return;
    }
    reset();
    setPending({ field, next });
  };

  const close = () => {
    setPending(null);
    reset();
  };

  return (
    <div className="space-y-5">
      {delivery && !delivery.configured && (
        <Alert tone="warning">
          Email delivery is not configured on the server (Resend API key missing), so no email is
          sent at the moment, whatever these switches say. Ask your developer to set it up.
        </Alert>
      )}
      {!canManage && (
        <Alert tone="info">Only the Super Admin can turn these emails on or off.</Alert>
      )}

      <section aria-labelledby="optional-emails-heading" className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="optional-emails-heading" className="text-sm font-semibold text-slate-900">
            Optional emails
          </h3>
          {value?.updatedAt && (
            <p className="text-xs text-slate-500">
              Last changed {dateTime(value.updatedAt)}
              {value.updatedBy && ` by ${value.updatedBy.name}`}.
            </p>
          )}
        </div>
        <ul className="divide-y divide-slate-100">
          {OPTIONAL_EMAIL_NOTIFICATION_FIELDS.map((field) => (
            <OptionalEmail
              key={field}
              field={field}
              value={current[field]}
              canManage={canManage}
              saving={isLoading}
              onToggle={toggle}
            />
          ))}
        </ul>
      </section>

      <section
        aria-labelledby="mandatory-emails-heading"
        className="space-y-2 border-t border-slate-100 pt-5"
      >
        <h3 id="mandatory-emails-heading" className="text-sm font-semibold text-slate-900">
          Security emails
        </h3>
        <p className="text-sm text-slate-600">
          Always sent: they protect customer accounts, so they cannot be turned off.
        </p>
        <ul className="divide-y divide-slate-100">
          {MANDATORY.map((email) => (
            <li
              key={email.key}
              className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="min-w-0 space-y-1 text-sm">
                <h4 className="font-medium text-slate-900">{email.name}</h4>
                <p className="text-slate-600">{email.description}</p>
              </div>
              <Pill tone="blue" className="self-start">
                <Icon name="shield" className="size-3" />
                Always on
              </Pill>
            </li>
          ))}
        </ul>
      </section>

      {delivery?.configured && (
        <p className="text-xs text-slate-500">
          Emails are sent through Resend after the action completes, so a delivery problem never
          blocks registration, checkout or order updates.
        </p>
      )}

      {pending && (
        <ConfirmDialog
          open
          onClose={close}
          onConfirm={() => save(pending.field, false)}
          tone="danger"
          title={`Turn ${OPTIONAL[pending.field].name.toLowerCase()} emails OFF?`}
          description={OPTIONAL[pending.field].whenOff}
          confirmLabel="Turn off"
          loading={isLoading}
          error={error}
        >
          <p>
            The change applies to the next email straight away and is recorded in the audit log.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
