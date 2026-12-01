import { useState } from 'react';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { DEFAULT_SETTINGS, SETTING_KEYS } from '@shop/shared/constants/settings';
import Alert from '../../../components/ui/Alert.jsx';
import Icon from '../../../components/ui/Icon.jsx';
import ConfirmDialog from '../../../components/ui/ConfirmDialog.jsx';
import { cn } from '../../../lib/cn.js';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { useGetAdminSettingsQuery, useUpdateAdminSettingsMutation } from '../api/settingsApi.js';
import AdminCard from '../components/AdminCard.jsx';
import AdminPageHeader from '../components/AdminPageHeader.jsx';
import { Pill } from '../components/AdminStatusBadge.jsx';
import { AdminErrorState, AdminLoadingState } from '../components/AdminStates.jsx';
import PermissionGuard from '../components/PermissionGuard.jsx';
import { useNotify } from '../useNotify.js';
import EmailNotificationsSettings from './EmailNotificationsSettings.jsx';
import HomeHeroForm from './HomeHeroForm.jsx';
import HomeNewsletterForm from './HomeNewsletterForm.jsx';
import HomePromoForm from './HomePromoForm.jsx';
import HomeValuePropsForm from './HomeValuePropsForm.jsx';
import ImageOptimizationForm from './ImageOptimizationForm.jsx';
import OrderLimitsForm from './OrderLimitsForm.jsx';
import SettingsNav from './SettingsNav.jsx';
import SteadfastSettings from './SteadfastSettings.jsx';
import StoreIdentityForm from './StoreIdentityForm.jsx';
import Switch from './Switch.jsx';
import useActiveSection from './useActiveSection.js';

const ON_TEXT =
  'Newly registered customers must verify their email address before accessing restricted account functionality.';
const OFF_TEXT =
  'Newly registered customers can use their accounts without verifying their email addresses.';

const dateTime = (iso) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );

function EmailVerificationSetting({ value, updatedAt, updatedBy }) {
  const notify = useNotify();
  const { can } = usePermissions();
  const canUpdate = can(PERMISSIONS.SETTINGS_UPDATE);
  const [confirming, setConfirming] = useState(false);
  const [update, { isLoading, error, reset }] = useUpdateAdminSettingsMutation();
  const next = !value;

  const close = () => {
    setConfirming(false);
    reset();
  };
  const save = async () => {
    const result = await update({ customerAccounts: { requireEmailVerification: next } });
    if (result.error) return; // shown in the dialog; the switch keeps the persisted value
    setConfirming(false);
    notify({
      tone: 'success',
      message: `Email verification is now ${result.data.customerAccounts.requireEmailVerification ? 'ON' : 'OFF'}.`,
    });
  };

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 space-y-2 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id="email-verification-label" className="font-medium text-slate-900">
            Require Email Verification
          </h3>
          <Pill tone={value ? 'green' : 'slate'}>{value ? 'ON' : 'OFF'}</Pill>
        </div>
        <div id="email-verification-description" className="space-y-1 text-slate-600">
          <p className={cn(value && 'text-slate-900')}>
            <span className="font-medium">When enabled:</span> {ON_TEXT}
          </p>
          <p className={cn(!value && 'text-slate-900')}>
            <span className="font-medium">When disabled:</span> {OFF_TEXT}
          </p>
        </div>
        <p className="text-xs text-slate-500">
          Applies to customer accounts only (staff are not affected). Turning it on also applies to
          existing customers who have not verified yet; turning it off never marks anyone as
          verified.
          {updatedAt && (
            <>
              {' '}
              Last changed {dateTime(updatedAt)}
              {updatedBy && ` by ${updatedBy.name}`}.
            </>
          )}
        </p>
      </div>
      <Switch
        checked={value}
        disabled={!canUpdate || isLoading}
        onClick={() => setConfirming(true)}
        labelledBy="email-verification-label"
        describedBy="email-verification-description"
      />
      {confirming && (
        <ConfirmDialog
          open
          onClose={close}
          onConfirm={save}
          tone={next ? 'primary' : 'danger'}
          title={next ? 'Turn email verification ON?' : 'Turn email verification OFF?'}
          description={next ? ON_TEXT : OFF_TEXT}
          confirmLabel={next ? 'Turn on' : 'Turn off'}
          loading={isLoading}
          error={error}
        >
          {next ? (
            <p>
              Customers who have not verified their email yet are signed out and must confirm their
              address before they can sign in or place orders again.
            </p>
          ) : (
            <p>
              Unverified customers can sign in and place orders. Their email stays unverified, and
              verification links already sent keep working.
            </p>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}

const GUEST_ON =
  'Anyone can order without an account: they give a delivery address and phone number (email optional) and get a private link to their order.';
const GUEST_OFF = 'Customers must sign in or create an account before they can place an order.';

function GuestCheckoutSetting({ value }) {
  const notify = useNotify();
  const { can } = usePermissions();
  const canUpdate = can(PERMISSIONS.SETTINGS_UPDATE);
  const [confirming, setConfirming] = useState(false);
  const [update, { isLoading, error, reset }] = useUpdateAdminSettingsMutation();
  const next = !value;

  const close = () => {
    setConfirming(false);
    reset();
  };
  const save = async () => {
    const result = await update({ customerAccounts: { allowGuestCheckout: next } });
    if (result.error) return;
    setConfirming(false);
    notify({
      tone: 'success',
      message: `Guest checkout is now ${result.data.customerAccounts.allowGuestCheckout ? 'ON' : 'OFF'}.`,
    });
  };

  return (
    <div className="flex flex-col gap-4 border-t border-slate-100 pt-6 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 space-y-2 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id="guest-checkout-label" className="font-medium text-slate-900">
            Allow Guest Checkout
          </h3>
          <Pill tone={value ? 'green' : 'slate'}>{value ? 'ON' : 'OFF'}</Pill>
        </div>
        <div id="guest-checkout-description" className="space-y-1 text-slate-600">
          <p className={cn(value && 'text-slate-900')}>
            <span className="font-medium">When enabled:</span> {GUEST_ON}
          </p>
          <p className={cn(!value && 'text-slate-900')}>
            <span className="font-medium">When disabled:</span> {GUEST_OFF}
          </p>
        </div>
        <p className="text-xs text-slate-500">
          Guest orders already placed are not affected: guests can still open and pay them.
        </p>
      </div>
      <Switch
        checked={value}
        disabled={!canUpdate || isLoading}
        onClick={() => setConfirming(true)}
        labelledBy="guest-checkout-label"
        describedBy="guest-checkout-description"
      />
      {confirming && (
        <ConfirmDialog
          open
          onClose={close}
          onConfirm={save}
          tone={next ? 'primary' : 'danger'}
          title={next ? 'Turn guest checkout ON?' : 'Turn guest checkout OFF?'}
          description={next ? GUEST_ON : GUEST_OFF}
          confirmLabel={next ? 'Turn on' : 'Turn off'}
          loading={isLoading}
          error={error}
        />
      )}
    </div>
  );
}

// Groups added after the first release: the defaults if an older API leaves one out.
const withDefaults = (data) =>
  data && {
    ...data,
    homePromo: data.homePromo ?? { ...DEFAULT_SETTINGS[SETTING_KEYS.HOME_PROMO], updatedAt: null },
    homeNewsletter: data.homeNewsletter ?? {
      ...DEFAULT_SETTINGS[SETTING_KEYS.HOME_NEWSLETTER],
      updatedAt: null,
    },
    homeValueProps: data.homeValueProps ?? {
      ...DEFAULT_SETTINGS[SETTING_KEYS.HOME_VALUE_PROPS],
      updatedAt: null,
    },
    imageOptimization: data.imageOptimization ?? {
      ...DEFAULT_SETTINGS[SETTING_KEYS.IMAGE_OPTIMIZATION],
      updatedAt: null,
    },
    steadfast: data.steadfast ?? {
      ...DEFAULT_SETTINGS[SETTING_KEYS.STEADFAST],
      updatedAt: null,
    },
    orderLimits: data.orderLimits ?? {
      ...DEFAULT_SETTINGS[SETTING_KEYS.ORDER_LIMITS],
      updatedAt: null,
    },
  };

const SECTION_IDS = [
  'settings-store',
  'settings-hero',
  'settings-promo',
  'settings-value-props',
  'settings-newsletter',
  'settings-images',
  'settings-customers',
  'settings-order-limits',
  'settings-steadfast',
  'settings-emails',
];

/** A labelled group of cards (Store, Home page, …). */
function SettingsGroup({ title, description, children }) {
  const id = `group-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  return (
    <div role="group" aria-labelledby={id} className="space-y-4">
      <div className="border-b border-slate-200 pb-2">
        <p id={id} className="text-xs font-semibold tracking-wider text-slate-500 uppercase">
          {title}
        </p>
        <p className="text-sm text-slate-500">{description}</p>
      </div>
      {children}
    </div>
  );
}

/**
 * One settings card with an icon and, for home page sections, whether the shop shows it now
 * (the saved value). The id is the menu's target; the scroll margin keeps it below the header.
 */
function SettingsCard({
  id,
  icon,
  title,
  description,
  on,
  onLabel = 'Shown in the shop',
  offLabel = 'Hidden',
  children,
}) {
  return (
    <div id={id} tabIndex={-1} className="scroll-mt-36 outline-none lg:scroll-mt-22">
      <AdminCard
        title={
          <span className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700"
            >
              <Icon name={icon} className="size-4" />
            </span>
            {title}
          </span>
        }
        description={<span className="block sm:pl-10.5">{description}</span>}
        actions={
          on === undefined ? undefined : (
            <Pill tone={on ? 'green' : 'slate'}>{on ? onLabel : offLabel}</Pill>
          )
        }
      >
        {children}
      </AdminCard>
    </div>
  );
}

function Settings() {
  const query = useGetAdminSettingsQuery();
  const { error, isLoading, refetch } = query;
  const data = withDefaults(query.data);
  const { can } = usePermissions();
  const [active, setActive] = useActiveSection(SECTION_IDS, Boolean(data));
  const promoOn = Boolean(data?.homePromo.enabled);
  const valuePropsOn = Boolean(data?.homeValueProps.enabled && data.homeValueProps.items.length);
  const newsletterOn = Boolean(data?.homeNewsletter.enabled);
  const orderLimitsOn = Boolean(data?.orderLimits.enabled);
  const imagesOn = Boolean(data?.imageOptimization.enabled);
  const steadfastOn = Boolean(data?.steadfast.enabled);
  const groups = [
    { label: 'Store', items: [{ id: 'settings-store', icon: 'home', short: 'Store identity' }] },
    {
      label: 'Home page',
      items: [
        { id: 'settings-hero', icon: 'image', short: 'Top banner' },
        { id: 'settings-promo', icon: 'tag', short: 'Promo banner', on: promoOn },
        { id: 'settings-value-props', icon: 'star', short: 'Why shop with us', on: valuePropsOn },
        { id: 'settings-newsletter', icon: 'mail', short: 'Newsletter', on: newsletterOn },
      ],
    },
    {
      label: 'Images',
      items: [{ id: 'settings-images', icon: 'image', short: 'Optimisation', on: imagesOn }],
    },
    {
      label: 'Customers',
      items: [
        { id: 'settings-customers', icon: 'shield', short: 'Sign-up & checkout' },
        { id: 'settings-order-limits', icon: 'bag', short: 'Order limit', on: orderLimitsOn },
      ],
    },
    {
      label: 'Courier',
      items: [{ id: 'settings-steadfast', icon: 'truck', short: 'Steadfast', on: steadfastOn }],
    },
    { label: 'Emails', items: [{ id: 'settings-emails', icon: 'mail', short: 'Notifications' }] },
  ];
  return (
    <>
      <AdminPageHeader
        title="Settings"
        description="Store-wide settings. Changes apply immediately and are recorded in the audit log."
        breadcrumbs={[{ label: 'Dashboard', to: '/admin' }, { label: 'Settings' }]}
      />
      {!can(PERMISSIONS.SETTINGS_UPDATE) && (
        <Alert tone="info" className="mb-4">
          You can view these settings but not change them.
        </Alert>
      )}
      {isLoading ? (
        <AdminCard>
          <AdminLoadingState label="Loading settings…" />
        </AdminCard>
      ) : error ? (
        <AdminCard>
          <AdminErrorState title="Could not load settings" error={error} onRetry={refetch} />
        </AdminCard>
      ) : (
        <div className="lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-8">
          <SettingsNav groups={groups} active={active} setActive={setActive} />
          <div className="space-y-10">
            <SettingsGroup
              title="Store"
              description="Your shop's name, logo and the text in the header and footer."
            >
              <SettingsCard
                id="settings-store"
                icon="home"
                title="Store identity"
                description="Site title, description, logo, header and footer shown in the shop."
              >
                {/* Remounts with the saved values after every save (the server's response). */}
                <StoreIdentityForm key={data.store.updatedAt ?? 'defaults'} store={data.store} />
              </SettingsCard>
            </SettingsGroup>

            <SettingsGroup
              title="Home page"
              description="The sections of the shop's home page, from top to bottom."
            >
              <SettingsCard
                id="settings-hero"
                icon="image"
                title="Home page banner"
                description="The built-in banner, or your own images that change automatically (up to 5)."
              >
                <HomeHeroForm key={data.homeHero.updatedAt ?? 'defaults'} hero={data.homeHero} />
              </SettingsCard>
              <SettingsCard
                id="settings-promo"
                icon="tag"
                title="Home page promo banner"
                description="The wide photo banner below the product rails: show or hide it and change its text, button and photo."
                on={promoOn}
              >
                <HomePromoForm
                  key={data.homePromo.updatedAt ?? 'defaults'}
                  promo={data.homePromo}
                />
              </SettingsCard>
              <SettingsCard
                id="settings-value-props"
                icon="star"
                title="Home page: why shop with us"
                description="The row of up to 4 icons with short texts (delivery, returns, …) above the newsletter."
                on={valuePropsOn}
              >
                <HomeValuePropsForm
                  key={data.homeValueProps.updatedAt ?? 'defaults'}
                  valueProps={data.homeValueProps}
                />
              </SettingsCard>
              <SettingsCard
                id="settings-newsletter"
                icon="mail"
                title="Home page newsletter"
                description="The email sign-up at the bottom of the home page. Addresses are saved and listed under Newsletter."
                on={newsletterOn}
              >
                <HomeNewsletterForm
                  key={data.homeNewsletter.updatedAt ?? 'defaults'}
                  newsletter={data.homeNewsletter}
                />
              </SettingsCard>
            </SettingsGroup>

            <SettingsGroup
              title="Images"
              description="How the shop's photos are delivered to customers."
            >
              <SettingsCard
                id="settings-images"
                icon="image"
                title="Image optimisation"
                description="Let Vercel resize and compress product, category and banner photos to the size each screen needs."
                on={imagesOn}
                onLabel="On"
                offLabel="Off"
              >
                <ImageOptimizationForm
                  key={data.imageOptimization.updatedAt ?? 'defaults'}
                  imageOptimization={data.imageOptimization}
                />
              </SettingsCard>
            </SettingsGroup>

            <SettingsGroup
              title="Customers & checkout"
              description="How customers sign up, sign in and place orders."
            >
              <SettingsCard
                id="settings-customers"
                icon="shield"
                title="Customer Registration & Security"
                description="How customer accounts are created and protected."
              >
                <EmailVerificationSetting
                  value={data.customerAccounts.requireEmailVerification}
                  updatedAt={data.customerAccounts.updatedAt}
                  updatedBy={data.customerAccounts.updatedBy}
                />
                <GuestCheckoutSetting value={data.customerAccounts.allowGuestCheckout ?? true} />
              </SettingsCard>
              <SettingsCard
                id="settings-order-limits"
                icon="bag"
                title="Order limit"
                description="Stops one customer from placing too many orders in a short time (e.g. fake orders). Checked by the server for guest and account orders."
                on={orderLimitsOn}
                onLabel="On"
                offLabel="Off"
              >
                <OrderLimitsForm
                  key={data.orderLimits.updatedAt ?? 'defaults'}
                  orderLimits={data.orderLimits}
                />
              </SettingsCard>
            </SettingsGroup>

            <SettingsGroup
              title="Courier"
              description="Delivery partners the shop sends parcels with."
            >
              <SettingsCard
                id="settings-steadfast"
                icon="truck"
                title="Steadfast"
                description="Send orders to Steadfast Courier, keep their delivery status in sync and show customers the tracking code."
                on={steadfastOn}
                onLabel="On"
                offLabel="Off"
              >
                <SteadfastSettings />
              </SettingsCard>
            </SettingsGroup>

            <SettingsGroup title="Emails" description="The emails the shop sends to customers.">
              <SettingsCard
                id="settings-emails"
                icon="mail"
                title="Email notifications"
                description="Which emails the shop sends. Security emails are always sent."
              >
                <EmailNotificationsSettings
                  value={data.emailNotifications}
                  delivery={data.emailDelivery}
                />
              </SettingsCard>
            </SettingsGroup>
          </div>
        </div>
      )}
    </>
  );
}

/** /admin/settings (needs `settings:read`; changes need `settings:update`). */
export default function SettingsPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.SETTINGS_READ}>
      <Settings />
    </PermissionGuard>
  );
}
