import { z } from 'zod';
import {
  HOME_HERO_LIMITS as H,
  HOME_NEWSLETTER_LIMITS as N,
  HOME_VALUE_PROPS_LIMITS as V,
  IMAGE_OPTIMIZATION_BOUNDS as IO,
  ORDER_LIMIT_MODES,
  ORDER_LIMITS_BOUNDS as OL,
  VALUE_PROP_ICONS,
  HOME_HERO_MODES,
  STORE_SETTINGS_LIMITS as L,
} from '../constants/settings.js';
import { OPTIONAL_EMAIL_NOTIFICATION_FIELDS } from '../constants/emailNotifications.js';
import { email, objectId } from './common.js';

/** `customer_accounts`: customer registration & security. Applies to customers only. */
export const customerAccountsSettings = z.strictObject({
  requireEmailVerification: z.boolean(),
  // Ordering without an account (guest checkout). ON by default.
  allowGuestCheckout: z.boolean(),
});

// Plain, single-purpose text: trimmed, length-limited, no control characters except line
// breaks in the multi-line fields. Never HTML (the storefront renders it as text).
// eslint-disable-next-line no-control-regex -- the point is to reject control characters
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const LINE_BREAK = /[\r\n]/;
const text = (max, { multiline = false } = {}) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters`)
    .refine((v) => !CONTROL.test(v), 'Contains characters that are not allowed')
    .refine((v) => multiline || !LINE_BREAK.test(v), 'Must be a single line');

/**
 * `general` (API name `store`): what an admin types. The logo is an uploaded image's id
 * (POST /admin/media) or null to remove it; the API stores the image reference.
 */
export const storeSettingsInput = z.strictObject({
  storeName: text(L.STORE_NAME_MAX),
  description: text(L.DESCRIPTION_MAX, { multiline: true }),
  logoId: objectId.nullable(),
  announcement: text(L.ANNOUNCEMENT_MAX),
  footerText: text(L.FOOTER_TEXT_MAX, { multiline: true }),
  shippingTitle: text(L.SHIPPING_TITLE_MAX),
  shippingText: text(L.SHIPPING_TEXT_MAX, { multiline: true }),
  copyright: text(L.COPYRIGHT_MAX),
  supportEmail: z.union([z.literal(''), email]),
  supportPhone: text(L.SUPPORT_PHONE_MAX).refine(
    (v) => /^[+0-9 ()./-]*$/.test(v),
    'Use digits, spaces and + ( ) - . / only',
  ),
  address: text(L.ADDRESS_MAX, { multiline: true }),
});

/**
 * A link: empty (no link) or a path inside the shop such as
 * `/products?sort=newest` or `/c/clothing`. No other sites and no `javascript:` URLs.
 */
const internalLink = z
  .string()
  .trim()
  .max(H.LINK_MAX, `At most ${H.LINK_MAX} characters`)
  .refine(
    (v) => v === '' || /^\/(?![/\\])[\w\-.~/?#[\]@!$&'()*+,;=%]*$/.test(v),
    'Use a path inside the shop, starting with / (e.g. /products)',
  );

/** One slide: an uploaded image (POST /admin/media), its alt text and an optional link. */
export const homeHeroSlideInput = z.strictObject({
  imageId: objectId,
  alt: text(H.ALT_MAX),
  link: internalLink,
});

/**
 * `home_hero` (API name `homeHero`): the home page banner. The slider: `slides` replaces the
 * whole list (order = the order shown), at most `HOME_HERO_LIMITS.SLIDES_MAX`. The built-in
 * banner: eyebrow, heading, text, photo (`imageId`, null = the built-in photo) and two buttons.
 */
export const homeHeroInput = z.strictObject({
  mode: z.enum(Object.values(HOME_HERO_MODES)),
  intervalSeconds: z.number().int().min(H.INTERVAL_MIN).max(H.INTERVAL_MAX),
  slides: z.array(homeHeroSlideInput).max(H.SLIDES_MAX, `At most ${H.SLIDES_MAX} images`),
  eyebrow: text(H.EYEBROW_MAX),
  title: text(H.TITLE_MAX).pipe(z.string().min(1, 'Enter a heading')),
  body: text(H.BODY_MAX, { multiline: true }),
  imageId: objectId.nullable(),
  imageAlt: text(H.ALT_MAX),
  primaryCtaLabel: text(H.CTA_LABEL_MAX),
  primaryCtaLink: internalLink,
  secondaryCtaLabel: text(H.CTA_LABEL_MAX),
  secondaryCtaLink: internalLink,
});

export const SLIDER_NEEDS_SLIDES = 'Add at least one image to use the slider';
export const BUTTON_NEEDS_LINK = 'Enter the page this button opens';

/**
 * Rules on the whole banner (checked on the saved result, not on each request, because a
 * request may change only some fields): the slider needs at least one image, and a button
 * with a label needs a link.
 * @returns {{ path: string, message: string }[]} field (API name) and message of each problem
 */
export function homeHeroProblems(value) {
  const problems = [];
  if (value.mode === HOME_HERO_MODES.SLIDER && value.slides.length === 0) {
    problems.push({ path: 'slides', message: SLIDER_NEEDS_SLIDES });
  }
  for (const cta of ['primaryCta', 'secondaryCta']) {
    if (value[`${cta}Label`] && !value[`${cta}Link`]) {
      problems.push({ path: `${cta}Link`, message: BUTTON_NEEDS_LINK });
    }
  }
  return problems;
}

/** The whole banner form: the same fields plus the rules above. */
export const homeHeroForm = homeHeroInput.superRefine((value, ctx) => {
  for (const { path, message } of homeHeroProblems(value)) {
    ctx.addIssue({ code: 'custom', path: [path], message });
  }
});

/**
 * `home_promo` (API name `homePromo`): the promo banner below the product rails. `enabled`
 * false hides it. `imageId`: an uploaded image (POST /admin/media), null = the built-in photo.
 */
export const homePromoInput = z.strictObject({
  enabled: z.boolean(),
  eyebrow: text(H.EYEBROW_MAX),
  title: text(H.TITLE_MAX).pipe(z.string().min(1, 'Enter a heading')),
  body: text(H.BODY_MAX, { multiline: true }),
  ctaLabel: text(H.CTA_LABEL_MAX),
  ctaLink: internalLink,
  imageId: objectId.nullable(),
  imageAlt: text(H.ALT_MAX),
});

/** Rules on the whole promo banner (checked on the saved result): a button label needs a link. */
export function homePromoProblems(value) {
  return value.ctaLabel && !value.ctaLink ? [{ path: 'ctaLink', message: BUTTON_NEEDS_LINK }] : [];
}

/** The whole promo banner form: the same fields plus the rule above. */
export const homePromoForm = homePromoInput.superRefine((value, ctx) => {
  for (const { path, message } of homePromoProblems(value)) {
    ctx.addIssue({ code: 'custom', path: [path], message });
  }
});

/**
 * `home_newsletter` (API name `homeNewsletter`): the newsletter sign-up on the home page.
 * `enabled` false hides it and the API refuses new sign-ups.
 */
export const homeNewsletterInput = z.strictObject({
  enabled: z.boolean(),
  title: text(N.TITLE_MAX).pipe(z.string().min(1, 'Enter a heading')),
  body: text(N.BODY_MAX, { multiline: true }),
  buttonLabel: text(N.BUTTON_LABEL_MAX).pipe(z.string().min(1, 'Enter the button text')),
});

/** One "why shop with us" item: an icon from the fixed list, a title and a short text. */
export const homeValuePropItem = z.strictObject({
  icon: z.enum(VALUE_PROP_ICONS, 'Choose an icon from the list'),
  title: text(V.TITLE_MAX).pipe(z.string().min(1, 'Enter a title')),
  body: text(V.BODY_MAX, { multiline: true }),
});

/**
 * `home_value_props` (API name `homeValueProps`): the "why shop with us" strip on the home
 * page. `items` replaces the whole list (order = the order shown), at most 4. `enabled: false`
 * or no items hides the strip.
 */
export const homeValuePropsInput = z.strictObject({
  enabled: z.boolean(),
  items: z.array(homeValuePropItem).max(V.ITEMS_MAX, `At most ${V.ITEMS_MAX} items`),
});

/**
 * `email_notifications` (API name `emailNotifications`): one ON/OFF switch per optional email
 * (constants/emailNotifications.js). Security emails have no field here, so they cannot be
 * switched off: a request naming one is a 400 (strict object).
 */
export const emailNotificationsSettings = z.strictObject(
  Object.fromEntries(OPTIONAL_EMAIL_NOTIFICATION_FIELDS.map((field) => [field, z.boolean()])),
);

/**
 * PATCH /admin/settings/email-notifications (Super Admin only). Any of the optional switches,
 * at least one; nothing else.
 */
export const emailNotificationsUpdateBody = emailNotificationsSettings
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Change at least one setting');

const wholeNumber = (min, max, unit) =>
  z
    .number('Enter a number')
    .int('Enter a whole number')
    .min(min, `At least ${min} ${unit}`.trim())
    .max(max, `At most ${max} ${unit}`.trim());

/**
 * `order_limits` (API name `orderLimits`): at most `maxOrders` orders per browser and/or IP
 * address (`mode`) in the last `windowHours` hours, guest and account orders together.
 */
export const orderLimitsSettings = z.strictObject({
  enabled: z.boolean(),
  maxOrders: wholeNumber(OL.MAX_ORDERS_MIN, OL.MAX_ORDERS_MAX, 'orders'),
  windowHours: wholeNumber(OL.WINDOW_HOURS_MIN, OL.WINDOW_HOURS_MAX, 'hours'),
  mode: z.enum(Object.values(ORDER_LIMIT_MODES), 'Choose device, IP address or both'),
});

/**
 * `image_optimization` (API name `imageOptimization`, public): whether the shop's images are
 * resized and compressed by the host (Vercel Image Optimization), and their quality.
 */
export const imageOptimizationSettings = z.strictObject({
  enabled: z.boolean(),
  quality: wholeNumber(IO.QUALITY_MIN, IO.QUALITY_MAX, ''),
});

/** `steadfast` (API name `steadfast`): what an admin may change. Credentials live in env. */
export const steadfastSettingsInput = z.strictObject({ enabled: z.boolean() });

/** Stored: the switch plus the last connection check (written by the API, never by input). */
export const steadfastSettingsStored = steadfastSettingsInput.extend({
  lastCheck: z
    .strictObject({
      at: z.coerce.date(),
      ok: z.boolean(),
      message: z.string().max(300),
    })
    .nullable(),
});

/**
 * PATCH /admin/settings. Only known groups and fields (strict: anything else is a 400, so no
 * mass assignment); at least one field.
 */
export const adminSettingsUpdateBody = z
  .strictObject({
    customerAccounts: customerAccountsSettings.partial(),
    store: storeSettingsInput.partial(),
    homeHero: homeHeroInput.partial(),
    homePromo: homePromoInput.partial(),
    homeNewsletter: homeNewsletterInput.partial(),
    homeValueProps: homeValuePropsInput.partial(),
    orderLimits: orderLimitsSettings.partial(),
    imageOptimization: imageOptimizationSettings.partial(),
    steadfast: steadfastSettingsInput.partial(),
  })
  .partial()
  .refine(
    (body) => Object.values(body).some((group) => group && Object.keys(group).length > 0),
    'Change at least one setting',
  );
