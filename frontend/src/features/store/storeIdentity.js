import { DEFAULT_SETTINGS, SETTING_KEYS } from '@shop/shared/constants/settings';
import { baseApi } from '../../api/baseApi.js';
import { config } from '../../lib/config.js';

/**
 * Public settings edited in /admin/settings (GET /settings/public): the store identity (name,
 * description, logo, announcement, footer and contact details) and the home page banner.
 * Loaded once per session and refreshed when an admin saves (the admin mutation invalidates
 * `StoreIdentity`). Plain text only: React escapes it; nothing here is rendered as HTML.
 */
export const storeIdentityApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getStoreIdentity: build.query({
      query: () => ({ url: '/settings/public' }),
      // { store, homeHero, homePromo, homeNewsletter, checkout }
      transformResponse: (data) => data,
      providesTags: ['StoreIdentity'],
    }),
  }),
});

export const { useGetStoreIdentityQuery } = storeIdentityApi;

const DEFAULTS = DEFAULT_SETTINGS[SETTING_KEYS.GENERAL];
const HERO_DEFAULTS = DEFAULT_SETTINGS[SETTING_KEYS.HOME_HERO];
const PROMO_DEFAULTS = DEFAULT_SETTINGS[SETTING_KEYS.HOME_PROMO];
const NEWSLETTER_DEFAULTS = DEFAULT_SETTINGS[SETTING_KEYS.HOME_NEWSLETTER];
const VALUE_PROPS_DEFAULTS = DEFAULT_SETTINGS[SETTING_KEYS.HOME_VALUE_PROPS];
const IMAGE_DEFAULTS = DEFAULT_SETTINGS[SETTING_KEYS.IMAGE_OPTIMIZATION];

/**
 * The values to show, with fallbacks so the shop never renders empty: the defaults while
 * loading or if the API is unreachable, and the app name (VITE_APP_NAME) without a store name.
 */
export function resolveStoreIdentity(store) {
  const value = { ...DEFAULTS, ...(store ?? {}) };
  const name = value.storeName || config.appName;
  return {
    ...value,
    name,
    copyrightLine: value.copyright || `© ${new Date().getFullYear()} ${name}.`,
    // One paragraph per non-empty line.
    shippingLines: value.shippingText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
  };
}

/**
 * Whether images go through the host's optimiser, and their quality (`imageOptimization`).
 * OFF while the settings load or if the API cannot be reached (images are then shown as they
 * are stored). Reads the cached settings without subscribing: every image uses this, and a
 * new subscriber would refetch the settings after an error (the store layout loads them).
 */
export function useImageOptimization() {
  const { data } = storeIdentityApi.endpoints.getStoreIdentity.useQueryState();
  return { ...IMAGE_DEFAULTS, ...(data?.imageOptimization ?? {}) };
}

export function useStoreIdentity() {
  const { data } = useGetStoreIdentityQuery();
  return resolveStoreIdentity(data?.store);
}

/**
 * Whether people can order without an account (/admin/settings). While the settings load:
 * `isLoading`. If they cannot be loaded: allowed (the API decides when the order is placed).
 */
export function useGuestCheckout() {
  const { data, isLoading } = useGetStoreIdentityQuery();
  return { allowed: data?.checkout?.guestCheckout ?? true, isLoading };
}

/**
 * The home page banner: `{ mode, intervalSeconds, slides }`, or `null` while the settings are
 * loading (the page waits instead of flashing the built-in banner before the slider). If the
 * API cannot be reached, the built-in banner.
 */
export function useHomeHero() {
  const { data, isLoading } = useGetStoreIdentityQuery();
  if (isLoading) return null;
  return { ...HERO_DEFAULTS, ...(data?.homeHero ?? {}) };
}

/**
 * A home page section edited in /admin/settings (`homePromo`, `homeNewsletter`), or `null`
 * while the settings load (so a section the admin turned off never flashes in). If the API
 * cannot be reached, the defaults.
 */
function useHomeSection(name, defaults) {
  const { data, isLoading } = useGetStoreIdentityQuery();
  if (isLoading) return null;
  return { ...defaults, ...(data?.[name] ?? {}) };
}

/** The promo banner below the product rails: `{ enabled, eyebrow, title, ..., image }`. */
export const useHomePromo = () => useHomeSection('homePromo', PROMO_DEFAULTS);

/** The newsletter sign-up: `{ enabled, title, body, buttonLabel }`. */
export const useHomeNewsletter = () => useHomeSection('homeNewsletter', NEWSLETTER_DEFAULTS);

/** The "why shop with us" strip: `{ enabled, items: [{ icon, title, body }] }`. */
export const useHomeValueProps = () => useHomeSection('homeValueProps', VALUE_PROPS_DEFAULTS);
