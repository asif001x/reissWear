import { DEFAULT_EMAIL_NOTIFICATIONS } from './emailNotifications.js';

// Global store settings (docs/DATABASE_SCHEMA.md `settings`): one document per group, each
// validated by its own schema (schemas/settings.js). The API enforces them; the SPA only shows
// them.

export const SETTING_KEYS = Object.freeze({
  // Customer registration & security
  CUSTOMER_ACCOUNTS: 'customer_accounts',
  // Store identity: name, description, logo, header announcement, footer and contact details
  GENERAL: 'general',
  // Home page banner: the built-in design, or an image slider
  HOME_HERO: 'home_hero',
  // Home page promo banner (below the product rails): ON/OFF, text, button and photo
  HOME_PROMO: 'home_promo',
  // Home page newsletter sign-up: ON/OFF and its text. Emails go to `newsletterSubscribers`.
  HOME_NEWSLETTER: 'home_newsletter',
  // Home page "why shop with us" strip: ON/OFF and up to 4 items (icon, title, text)
  HOME_VALUE_PROPS: 'home_value_props',
  // Orders per device and/or IP address in a rolling time window (guest and account orders).
  ORDER_LIMITS: 'order_limits',
  // Image optimisation by the host (Vercel): ON/OFF and quality. Public (the shop builds the
  // image URLs); it only has an effect in a build made for it (VITE_IMAGE_OPTIMIZER=vercel).
  IMAGE_OPTIMIZATION: 'image_optimization',
  // Steadfast courier: ON/OFF (the API credentials are environment variables, never here) and
  // the result of the last connection check.
  STEADFAST: 'steadfast',
  // Optional transactional emails (welcome, staff invitation, order emails): ON/OFF each.
  // Changed by the Super Admin only (`email_notifications:manage`).
  EMAIL_NOTIFICATIONS: 'email_notifications',
});

/**
 * What the order limit counts by: the browser (a random id in an httpOnly cookie), the IP
 * address, or both (refused when either one reaches the limit). Many customers can share one
 * IP address (mobile networks, offices), so `device` is the default.
 */
export const ORDER_LIMIT_MODES = Object.freeze({ DEVICE: 'device', IP: 'ip', BOTH: 'both' });

/** Bounds of the order limit settings. */
export const ORDER_LIMITS_BOUNDS = Object.freeze({
  MAX_ORDERS_MIN: 1,
  MAX_ORDERS_MAX: 100,
  WINDOW_HOURS_MIN: 1,
  // One week: counts older than this are not kept.
  WINDOW_HOURS_MAX: 168,
});

/** Quality of optimised images (1–100; higher = sharper and larger files). */
export const IMAGE_OPTIMIZATION_BOUNDS = Object.freeze({ QUALITY_MIN: 30, QUALITY_MAX: 100 });

/** Home page banner: the built-in design (`classic`) or the admin's images (`slider`). */
export const HOME_HERO_MODES = Object.freeze({ CLASSIC: 'classic', SLIDER: 'slider' });

/** Limits of the home page banner slider. */
export const HOME_HERO_LIMITS = Object.freeze({
  SLIDES_MAX: 5,
  ALT_MAX: 120,
  LINK_MAX: 200,
  INTERVAL_MIN: 3,
  INTERVAL_MAX: 15,
  // The built-in banner's text
  EYEBROW_MAX: 40,
  TITLE_MAX: 90,
  BODY_MAX: 240,
  CTA_LABEL_MAX: 30,
});

/** Maximum lengths of the home page newsletter sign-up text. */
export const HOME_NEWSLETTER_LIMITS = Object.freeze({
  TITLE_MAX: 90,
  BODY_MAX: 240,
  BUTTON_LABEL_MAX: 30,
});

/** Limits of the home page "why shop with us" strip. */
export const HOME_VALUE_PROPS_LIMITS = Object.freeze({
  ITEMS_MAX: 4,
  TITLE_MAX: 60,
  BODY_MAX: 200,
});

/** Icons an admin can choose for a "why shop with us" item (names of the SPA's Icon set). */
export const VALUE_PROP_ICONS = Object.freeze([
  'truck',
  'returns',
  'leaf',
  'shield',
  'card',
  'bag',
  'box',
  'tag',
  'star',
  'check',
  'mail',
  'home',
  'user',
  'layers',
]);

/** Maximum lengths of the store identity fields (plain text, shown escaped). */
export const STORE_SETTINGS_LIMITS = Object.freeze({
  STORE_NAME_MAX: 60,
  DESCRIPTION_MAX: 300,
  ANNOUNCEMENT_MAX: 160,
  FOOTER_TEXT_MAX: 500,
  SHIPPING_TITLE_MAX: 40,
  SHIPPING_TEXT_MAX: 600,
  COPYRIGHT_MAX: 120,
  SUPPORT_PHONE_MAX: 30,
  ADDRESS_MAX: 200,
});

/**
 * Values used when a group has never been saved (a fresh installation, or a database created
 * before the group existed). Email verification is OFF by default. An empty `storeName` means
 * "use the app name the SPA was built with" (VITE_APP_NAME); an empty `announcement` hides the
 * announcement bar; an empty `copyright` shows "© <year> <store name>.".
 */
export const DEFAULT_SETTINGS = Object.freeze({
  [SETTING_KEYS.CUSTOMER_ACCOUNTS]: Object.freeze({
    requireEmailVerification: false,
    allowGuestCheckout: true,
  }),
  [SETTING_KEYS.GENERAL]: Object.freeze({
    storeName: '',
    description: '',
    logo: null,
    announcement: 'Delivery options and fees shown at checkout · 30-day returns',
    footerText:
      'Considered essentials for wardrobe and home, chosen for their materials and made to last.',
    // Footer column and the product page tab; one paragraph per line, empty text hides the column.
    shippingTitle: 'Shipping & returns',
    shippingText:
      'Delivery options, fees and estimated delivery times are shown at checkout, before you place your order.\nFree returns within 30 days of delivery, in original condition.',
    copyright: '',
    supportEmail: '',
    supportPhone: '',
    address: '',
  }),
  // The built-in banner until an admin chooses the slider and uploads images.
  [SETTING_KEYS.HOME_HERO]: Object.freeze({
    mode: HOME_HERO_MODES.CLASSIC,
    intervalSeconds: 5,
    slides: Object.freeze([]),
    // The built-in banner. `image: null` = the built-in photo; an empty button label hides
    // that button.
    eyebrow: 'The Autumn Edit',
    title: 'Considered essentials, made to last.',
    body: 'Natural fibres, honest materials and quiet design: pieces chosen to be worn, used and loved for years.',
    image: null,
    imageAlt: 'Garments in warm, neutral tones hanging in a boutique',
    primaryCtaLabel: 'Shop new arrivals',
    primaryCtaLink: '/products?sort=newest',
    secondaryCtaLabel: 'Explore clothing',
    secondaryCtaLink: '/c/clothing',
  }),
  // Promo banner: same limits as the built-in hero (HOME_HERO_LIMITS). `image: null` = the
  // built-in photo; an empty button label hides the button.
  [SETTING_KEYS.HOME_PROMO]: Object.freeze({
    enabled: true,
    eyebrow: 'The Home Edit',
    title: 'Soft light, warm materials, slower evenings.',
    body: 'Lighting, seating and handmade tableware for rooms that feel lived in.',
    ctaLabel: 'Shop home',
    ctaLink: '/c/home',
    image: null,
    imageAlt: 'A calm living room with a cream sofa and soft daylight',
  }),
  // OFF until the shop is hosted where it works (each optimised image counts against the
  // host's image quota).
  [SETTING_KEYS.IMAGE_OPTIMIZATION]: Object.freeze({ enabled: false, quality: 75 }),
  // OFF until an admin turns it on (and the server has the Steadfast credentials).
  [SETTING_KEYS.STEADFAST]: Object.freeze({ enabled: false, lastCheck: null }),
  // At most 2 orders per browser in a rolling 24 hours, guest and account orders together.
  [SETTING_KEYS.ORDER_LIMITS]: Object.freeze({
    enabled: true,
    maxOrders: 2,
    windowHours: 24,
    mode: ORDER_LIMIT_MODES.DEVICE,
  }),
  [SETTING_KEYS.HOME_NEWSLETTER]: Object.freeze({
    enabled: true,
    title: 'Letters from the studio',
    body: 'New arrivals, restocks and the stories behind how things are made. Occasional, never noisy.',
    buttonLabel: 'Subscribe',
  }),
  // The previous static strip. Never state delivery fees or times here: checkout shows them.
  [SETTING_KEYS.HOME_VALUE_PROPS]: Object.freeze({
    enabled: true,
    items: Object.freeze([
      Object.freeze({
        icon: 'truck',
        title: 'Clear delivery costs',
        body: 'Delivery options, fees and estimated times are shown at checkout, before you order.',
      }),
      Object.freeze({
        icon: 'returns',
        title: '30-day returns',
        body: 'Changed your mind? Send it back within 30 days of delivery.',
      }),
      Object.freeze({
        icon: 'leaf',
        title: 'Better materials',
        body: 'Organic, recycled and natural fibres wherever we can source them.',
      }),
      Object.freeze({
        icon: 'shield',
        title: 'Built to last',
        body: 'Every piece is chosen for its materials and construction, not the season.',
      }),
    ]),
  }),
  [SETTING_KEYS.EMAIL_NOTIFICATIONS]: DEFAULT_EMAIL_NOTIFICATIONS,
});
