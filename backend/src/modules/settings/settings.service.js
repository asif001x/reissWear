import mongoose from 'mongoose';
import { z } from 'zod';
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES } from '@shop/shared/constants/audit';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { DEFAULT_SETTINGS, HOME_HERO_LIMITS, SETTING_KEYS } from '@shop/shared/constants/settings';
import {
  customerAccountsSettings,
  emailNotificationsSettings,
  homeHeroInput,
  homeHeroProblems,
  homeNewsletterInput,
  homePromoInput,
  homePromoProblems,
  homeValuePropsInput,
  imageOptimizationSettings,
  orderLimitsSettings,
  steadfastSettingsStored,
  storeSettingsInput,
} from '@shop/shared/schemas/settings';
import { env } from '../../config/env.js';
import { isEmailConfigured, senderName } from '../../integrations/email/index.js';
import { ApiError } from '../../lib/ApiError.js';
import { inTransaction } from '../../lib/transaction.js';
import * as audit from '../audit/audit.service.js';
import { MEDIA_ENTITY_TYPES } from '../media/media.model.js';
import {
  attachMedia,
  detachMedia,
  removeUnusedMedia,
  replaceImage,
  toImageRef,
  toPublicImageRef,
} from '../media/media.service.js';
import { User } from '../users/user.model.js';
import { Setting } from './setting.model.js';

/**
 * Global settings (admin `/admin/settings`, public `/settings/public`). Every read goes to the
 * database: there is no in-process cache, so a change takes effect on the next request of
 * every API instance without a restart. One indexed lookup by `key`; callers only read a
 * setting when it matters (e.g. the email verification check only runs for unverified
 * customers).
 */

// Stored image reference (an uploaded image the settings document is listed as using).
const storedImage = z.object({
  media: z.custom((v) => mongoose.isValidObjectId(v), 'Invalid media id'),
  url: z.string(),
  width: z.number().nullable().optional(),
  height: z.number().nullable().optional(),
});

// `general`: the admin's text plus the logo's image reference.
const storeStored = storeSettingsInput
  .omit({ logoId: true })
  .extend({ logo: storedImage.nullable() });

// `home_hero`: each slide keeps its image reference instead of the uploaded image's id.
const heroSlideStored = homeHeroInput.shape.slides.element
  .omit({ imageId: true })
  .extend({ image: storedImage });
const homeHeroStored = homeHeroInput.omit({ imageId: true }).extend({
  slides: z.array(heroSlideStored).max(HOME_HERO_LIMITS.SLIDES_MAX),
  image: storedImage.nullable(),
});

// `home_promo`: the admin's text plus the photo's image reference (null = the built-in photo).
const homePromoStored = homePromoInput
  .omit({ imageId: true })
  .extend({ image: storedImage.nullable() });

const imageIdOf = (ref) => ref?.media?.toString() ?? null;

/** Every image the home banner uses: the built-in banner's photo and the slides. */
const heroImageIds = (value) =>
  new Set([imageIdOf(value.image), ...value.slides.map((s) => imageIdOf(s.image))].filter(Boolean));

/** Text fields: merged over the stored value; every given field is "touched". */
async function applyFields(group, before, fields) {
  return {
    after: group.stored.parse({ ...before, ...fields }),
    touched: Object.keys(fields),
    released: [],
  };
}

/**
 * Groups and their API names (the API uses camelCase, documents use the key). `stored`
 * validates what is kept; `view` is what the APIs return; `apply` merges a validated request
 * into the stored value (attaching and releasing images in the same transaction).
 */
const GROUPS = Object.freeze({
  customerAccounts: {
    key: SETTING_KEYS.CUSTOMER_ACCOUNTS,
    stored: customerAccountsSettings,
    view: (value) => value,
    auditValue: (value) => value,
    apply: (before, input) => applyFields(GROUPS.customerAccounts, before, input),
  },
  // Optional emails, one switch each (Super Admin only: PATCH /admin/settings/email-notifications).
  emailNotifications: {
    key: SETTING_KEYS.EMAIL_NOTIFICATIONS,
    stored: emailNotificationsSettings,
    view: (value) => value,
    auditValue: (value) => value,
    apply: (before, input) => applyFields(GROUPS.emailNotifications, before, input),
  },
  store: {
    key: SETTING_KEYS.GENERAL,
    stored: storeStored,
    view: ({ logo, ...text }) => ({ ...text, logo: toPublicImageRef(logo) }),
    // Audit entries name the image by id; text values are recorded as they are.
    auditValue: (value, field) => (field === 'logo' ? imageIdOf(value) : value),
    async apply(before, { logoId, ...fields }, { session, entity }) {
      const result = await applyFields(GROUPS.store, before, fields);
      if (logoId !== undefined) {
        const logo = await replaceImage(before.logo, logoId, entity, {
          session,
          path: 'body.store.logoId',
        });
        result.after.logo = logo.ref ? { ...logo.ref } : null;
        result.released.push(logo.released);
        result.touched.push('logo');
      }
      return result;
    },
  },
  homeHero: {
    key: SETTING_KEYS.HOME_HERO,
    stored: homeHeroStored,
    view: ({ slides, image, ...rest }) => ({
      ...rest,
      image: toPublicImageRef(image),
      slides: slides.map((slide) => ({
        image: toPublicImageRef(slide.image),
        alt: slide.alt,
        link: slide.link,
      })),
    }),
    // Images are recorded by id (no URLs).
    auditValue: (value, field) => {
      if (field === 'image') return imageIdOf(value);
      if (field === 'slides') {
        return value.map(({ image, alt, link }) => ({ mediaId: imageIdOf(image), alt, link }));
      }
      return value;
    },
    /**
     * `imageId` sets the built-in banner's photo (null = the built-in one); `slides` replaces
     * the whole list. Images new to the banner are attached (404 if one is not an uploaded
     * image); images it no longer uses anywhere are released (deleted after the commit if
     * nothing else uses them). The result must satisfy `homeHeroProblems` (400 otherwise).
     */
    async apply(before, { slides, imageId, ...fields }, { session, entity }) {
      const result = await applyFields(GROUPS.homeHero, before, fields);
      const known = new Map(
        [before.image, ...before.slides.map((s) => s.image)]
          .filter(Boolean)
          .map((ref) => [imageIdOf(ref), ref]),
      );
      const refOf = async (id, path) => {
        if (!known.has(id)) {
          known.set(id, toImageRef(await attachMedia(id, entity, { session, path })));
        }
        return known.get(id);
      };
      const next = { ...result.after };
      if (imageId !== undefined) {
        next.image = imageId ? await refOf(imageId, 'body.homeHero.imageId') : null;
        result.touched.push('image');
      }
      if (slides !== undefined) {
        next.slides = [];
        for (const [index, slide] of slides.entries()) {
          const path = `body.homeHero.slides.${index}.imageId`;
          next.slides.push({
            image: await refOf(slide.imageId, path),
            alt: slide.alt,
            link: slide.link,
          });
        }
        result.touched.push('slides');
      }
      const stillUsed = heroImageIds(next);
      for (const id of heroImageIds(before)) {
        if (stillUsed.has(id)) continue;
        await detachMedia(id, entity, { session });
        result.released.push(id);
      }
      result.after = GROUPS.homeHero.stored.parse(next);
      const problems = homeHeroProblems(result.after);
      if (problems.length) {
        throw ApiError.badRequest(
          ERROR_CODES.VALIDATION_ERROR,
          problems[0].message,
          problems.map(({ path, message }) => ({ path: `body.homeHero.${path}`, message })),
        );
      }
      return result;
    },
  },
  // Promo banner below the product rails: ON/OFF, text, button and photo.
  homePromo: {
    key: SETTING_KEYS.HOME_PROMO,
    stored: homePromoStored,
    view: ({ image, ...text }) => ({ ...text, image: toPublicImageRef(image) }),
    auditValue: (value, field) => (field === 'image' ? imageIdOf(value) : value),
    /** `imageId` replaces the photo (null = the built-in one); a button label needs a link. */
    async apply(before, { imageId, ...fields }, { session, entity }) {
      const result = await applyFields(GROUPS.homePromo, before, fields);
      if (imageId !== undefined) {
        const image = await replaceImage(before.image, imageId, entity, {
          session,
          path: 'body.homePromo.imageId',
        });
        result.after.image = image.ref ? { ...image.ref } : null;
        result.released.push(image.released);
        result.touched.push('image');
      }
      const problems = homePromoProblems(result.after);
      if (problems.length) {
        throw ApiError.badRequest(
          ERROR_CODES.VALIDATION_ERROR,
          problems[0].message,
          problems.map(({ path, message }) => ({ path: `body.homePromo.${path}`, message })),
        );
      }
      return result;
    },
  },
  // Newsletter sign-up on the home page: ON/OFF (OFF also refuses new sign-ups) and its text.
  homeNewsletter: {
    key: SETTING_KEYS.HOME_NEWSLETTER,
    stored: homeNewsletterInput,
    view: (value) => value,
    auditValue: (value) => value,
    apply: (before, input) => applyFields(GROUPS.homeNewsletter, before, input),
  },
  // "Why shop with us" strip on the home page: ON/OFF and up to 4 items (icon, title, text).
  homeValueProps: {
    key: SETTING_KEYS.HOME_VALUE_PROPS,
    stored: homeValuePropsInput,
    view: (value) => value,
    auditValue: (value) => value,
    apply: (before, input) => applyFields(GROUPS.homeValueProps, before, input),
  },
  // Image optimisation by the host: ON/OFF and quality (public: the shop builds image URLs).
  imageOptimization: {
    key: SETTING_KEYS.IMAGE_OPTIMIZATION,
    stored: imageOptimizationSettings,
    view: (value) => value,
    auditValue: (value) => value,
    apply: (before, input) => applyFields(GROUPS.imageOptimization, before, input),
  },
  // Steadfast courier: ON/OFF (admin) and the last connection check (written by the API).
  // The credentials are environment variables: never stored here.
  steadfast: {
    key: SETTING_KEYS.STEADFAST,
    stored: steadfastSettingsStored,
    view: (value) => value,
    auditValue: (value) => value,
    apply: (before, input) => applyFields(GROUPS.steadfast, before, input),
  },
  // Orders per browser and/or IP address in a rolling window (admin only, never public).
  orderLimits: {
    key: SETTING_KEYS.ORDER_LIMITS,
    stored: orderLimitsSettings,
    view: (value) => value,
    auditValue: (value) => value,
    apply: (before, input) => applyFields(GROUPS.orderLimits, before, input),
  },
});

/** The groups the storefront may read (GET /settings/public). */
const PUBLIC_GROUPS = [
  'store',
  'homeHero',
  'homePromo',
  'homeNewsletter',
  'homeValueProps',
  'imageOptimization',
];

/**
 * The stored value of a group, merged over its defaults and validated. A missing document
 * (fresh installation) or an invalid stored value gives the defaults.
 */
function valueOf(group, doc) {
  const merged = { ...DEFAULT_SETTINGS[group.key], ...(doc?.value ?? {}) };
  const parsed = group.stored.safeParse(merged);
  return parsed.success ? parsed.data : group.stored.parse({ ...DEFAULT_SETTINGS[group.key] });
}

const readDoc = (group, session = null) =>
  Setting.findOne({ key: group.key }).session(session).lean();

/**
 * Whether customers must verify their email address (`customer_accounts`). OFF by default.
 * Read from the database on every call (see above). Applies to customer accounts only.
 */
export async function isEmailVerificationRequired({ session = null } = {}) {
  const group = GROUPS.customerAccounts;
  return valueOf(group, await readDoc(group, session)).requireEmailVerification;
}

/**
 * Whether people may order without an account (`customer_accounts.allowGuestCheckout`). ON by
 * default. Read from the database on every call.
 */
export async function isGuestCheckoutAllowed({ session = null } = {}) {
  const group = GROUPS.customerAccounts;
  return valueOf(group, await readDoc(group, session)).allowGuestCheckout;
}

/**
 * Whether an optional email (`email_notifications`, field name such as `orderPlaced`) is ON.
 * ON by default. Read from the database on every call, so a change applies to the next email
 * on every API instance. Security emails never ask: they are always sent.
 */
export async function isEmailNotificationEnabled(field, { session = null } = {}) {
  const group = GROUPS.emailNotifications;
  return valueOf(group, await readDoc(group, session))[field] !== false;
}

/**
 * Whether the home page newsletter sign-up is ON (`home_newsletter.enabled`). ON by default.
 * Read from the database on every call.
 */
export async function isNewsletterEnabled({ session = null } = {}) {
  const group = GROUPS.homeNewsletter;
  return valueOf(group, await readDoc(group, session)).enabled;
}

/**
 * The order limit (`order_limits`): ON by default, 2 orders per browser in 24 hours. Read from
 * the database on every order (in its transaction), so a change applies to the next order.
 */
export async function getOrderLimits({ session = null } = {}) {
  const group = GROUPS.orderLimits;
  return valueOf(group, await readDoc(group, session));
}

/** The Steadfast setting (`steadfast`): `{ enabled, lastCheck }`. OFF by default. */
export async function getSteadfastSettings({ session = null } = {}) {
  const group = GROUPS.steadfast;
  return valueOf(group, await readDoc(group, session));
}

/** Saves the result of a Steadfast connection check (not an admin edit: no audit here). */
export async function saveSteadfastCheck(lastCheck) {
  const group = GROUPS.steadfast;
  const doc = await ensureDoc(group, null);
  const value = group.stored.parse({ ...valueOf(group, doc), lastCheck });
  await Setting.updateOne({ _id: doc._id }, { $set: { value } });
  return value;
}

/** A stored image URL as an absolute URL (emails are opened outside the shop). */
const absoluteUrl = (url) => {
  if (!url) return null;
  if (/^https?:\/\//.test(url)) return url;
  return url.startsWith('/') ? `${env.CLIENT_URL}${url}` : null;
};

/**
 * Brand of every email (templates/layout.js): the store name (else the EMAIL_FROM display
 * name), the logo and the public support contacts from Settings → Store identity.
 */
export async function getEmailBranding() {
  const group = GROUPS.store;
  const store = valueOf(group, await readDoc(group));
  return {
    name: store.storeName || senderName(),
    logoUrl: absoluteUrl(store.logo?.url),
    supportEmail: store.supportEmail,
    supportPhone: store.supportPhone,
    address: store.address,
  };
}

/**
 * GET /settings/public: what the storefront shows. `store` (name, description, logo,
 * announcement, footer, contact), `homeHero` (the home page banner), `homePromo` (the promo
 * banner), `homeNewsletter` (the newsletter sign-up) and `homeValueProps` (the "why shop with
 * us" strip). Only these: no admin
 * settings, no editor identity.
 */
export async function getPublicSettings() {
  const keys = [...PUBLIC_GROUPS.map((name) => GROUPS[name].key), SETTING_KEYS.CUSTOMER_ACCOUNTS];
  const docs = await Setting.find({ key: mongoose.trusted({ $in: keys }) }).lean();
  const byKey = Object.fromEntries(docs.map((d) => [d.key, d]));
  const accounts = valueOf(GROUPS.customerAccounts, byKey[SETTING_KEYS.CUSTOMER_ACCOUNTS]);
  return {
    ...Object.fromEntries(
      PUBLIC_GROUPS.map((name) => {
        const group = GROUPS[name];
        return [name, group.view(valueOf(group, byKey[group.key]))];
      }),
    ),
    // Only whether checkout without an account is open (the API enforces it at placement).
    checkout: { guestCheckout: accounts.allowGuestCheckout },
  };
}

/**
 * Inserts every group that has no document yet, with its defaults (email verification OFF).
 * Never changes an existing document: an admin's choice survives restarts, seeds and
 * migrations. Called by the seed and whenever the API connects to MongoDB.
 * @returns {Promise<string[]>} the keys that were created
 */
export async function ensureDefaultSettings() {
  const created = [];
  for (const { key } of Object.values(GROUPS)) {
    const result = await Setting.updateOne(
      { key },
      { $setOnInsert: { key, value: { ...DEFAULT_SETTINGS[key] }, updatedBy: null } },
      { upsert: true },
    );
    if (result.upsertedCount) created.push(key);
  }
  return created;
}

/** GET /admin/settings: the persisted values (defaults where nothing was saved). */
export async function getAdminSettings() {
  const keys = Object.values(GROUPS).map((g) => g.key);
  const docs = await Setting.find({ key: mongoose.trusted({ $in: keys }) }).lean();
  const byKey = Object.fromEntries(docs.map((d) => [d.key, d]));
  const editors = await User.find(
    { _id: mongoose.trusted({ $in: docs.map((d) => d.updatedBy).filter(Boolean) }) },
    { name: 1, email: 1 },
  ).lean();
  const editorOf = Object.fromEntries(editors.map((u) => [u._id.toString(), u]));
  const groups = Object.fromEntries(
    Object.entries(GROUPS).map(([name, group]) => {
      const doc = byKey[group.key];
      const editor = doc?.updatedBy ? editorOf[doc.updatedBy.toString()] : null;
      return [
        name,
        {
          ...group.view(valueOf(group, doc)),
          updatedAt: doc?.updatedBy ? doc.updatedAt : null,
          updatedBy: editor ? { id: editor._id.toString(), name: editor.name } : null,
        },
      ];
    }),
  );
  // Read-only: whether email can be sent at all. Never the API key or the sender address.
  return {
    ...groups,
    emailDelivery: { provider: env.EMAIL_PROVIDER, configured: isEmailConfigured() },
  };
}

/**
 * PATCH /admin/settings/email-notifications (Super Admin only; body validated by
 * `emailNotificationsUpdateBody`, so security emails have no switch). Same rules as every
 * settings change: one `settings.updated` audit entry per changed switch, in the transaction.
 */
export const updateEmailNotifications = (actor, changes, context = null) =>
  updateSettings(actor, { emailNotifications: changes }, context);

/** The group document, created with its defaults if missing (its id is the media owner). */
const ensureDoc = (group, session) =>
  Setting.findOneAndUpdate(
    { key: group.key },
    {
      $setOnInsert: { key: group.key, value: { ...DEFAULT_SETTINGS[group.key] }, updatedBy: null },
    },
    { upsert: true, session, returnDocument: 'after' },
  ).lean();

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * PATCH /admin/settings (body validated by `adminSettingsUpdateBody`: known groups and fields
 * only). Each changed field writes one `settings.updated` audit entry (setting, before, after;
 * actor and time are part of every entry) in the same transaction as the change. Saving the
 * current value changes nothing and is not audited. New images (store logo, banner slides) are
 * attached to the settings document (they must be uploaded images: 404 otherwise); replaced or
 * removed images are deleted after the commit if nothing else uses them.
 */
export async function updateSettings(actor, changes, context = null) {
  const released = await inTransaction(async (session) => {
    const releasedIds = [];
    for (const [name, input] of Object.entries(changes)) {
      const group = GROUPS[name];
      const doc = await ensureDoc(group, session);
      const before = valueOf(group, doc);
      const entity = { entityType: MEDIA_ENTITY_TYPES.SETTING, entityId: doc._id };
      const {
        after,
        touched,
        released: freed,
      } = await group.apply(before, input, {
        session,
        entity,
      });
      releasedIds.push(...freed);
      const changed = touched.filter((k) => !same(before[k], after[k]));
      if (!changed.length) continue;
      await Setting.updateOne(
        { _id: doc._id },
        { $set: { value: after, updatedBy: actor.id } },
        { session },
      );
      for (const setting of changed) {
        await audit.record(
          {
            action: AUDIT_ACTIONS.SETTINGS_UPDATED,
            actor,
            targetType: AUDIT_TARGET_TYPES.SETTING,
            targetId: doc._id,
            metadata: {
              key: group.key,
              setting,
              before: group.auditValue(before[setting], setting),
              after: group.auditValue(after[setting], setting),
            },
            context,
          },
          { session },
        );
      }
    }
    return releasedIds;
  });
  await removeUnusedMedia(released);
  return getAdminSettings();
}
