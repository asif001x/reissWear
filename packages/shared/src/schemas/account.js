import { z } from 'zod';
import { objectId } from './common.js';
import { personName } from './auth.js';

export const MAX_ADDRESSES = 10;

const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max, `Must be at most ${max} characters`)
    .transform((v) => v || undefined)
    .optional();

const requiredText = (label, max) =>
  z.string().trim().min(1, `Enter ${label}`).max(max, `Must be at most ${max} characters`);

/** Digits with optional +, spaces, dashes, dots and brackets; 7–15 digits in total. */
const isPhone = (v) => {
  const digits = v.replace(/\D/g, '').length;
  return /^\+?[\d\s\-().]{7,25}$/.test(v) && digits >= 7 && digits <= 15;
};

export const phone = z.string().trim().refine(isPhone, 'Enter a valid phone number');

/** Optional phone on the profile: an empty string clears it (stored as null). */
const optionalPhone = z
  .string()
  .trim()
  .refine((v) => v === '' || isPhone(v), 'Enter a valid phone number')
  .transform((v) => v || null);

const POSTAL_CODE = /^[A-Za-z0-9][A-Za-z0-9 -]{1,10}[A-Za-z0-9]$/;

/**
 * Postal codes are optional (not every country uses them); an empty string means none. Stored
 * as null when absent.
 */
const postalCode = z
  .string()
  .trim()
  .refine((v) => v === '' || POSTAL_CODE.test(v), 'Enter a valid postal code')
  .transform((v) => v || null);

/**
 * Address fields (address book and checkout). Not tied to one country: `state` is the state,
 * region or division, `city` the city or district, `area` an optional neighbourhood or area.
 */
export const addressFields = {
  fullName: personName,
  phone,
  line1: requiredText('the street address', 200),
  line2: optionalText(200),
  area: optionalText(100),
  city: requiredText('a city or district', 100),
  state: requiredText('a state, region or division', 100),
  postalCode: postalCode.optional(),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'Choose a country'),
};

export const addressBody = z.strictObject({ ...addressFields, isDefault: z.boolean().optional() });

// On update an empty line2 means "clear it" (null), while an omitted field stays unchanged.
export const addressUpdateBody = z
  .strictObject({
    ...addressFields,
    line2: z
      .string()
      .trim()
      .max(200, 'Must be at most 200 characters')
      .transform((v) => v || null),
    area: z
      .string()
      .trim()
      .max(100, 'Must be at most 100 characters')
      .transform((v) => v || null),
    postalCode,
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Change at least one field');

export const addressIdParams = z.strictObject({ addressId: objectId });

// Customers may change only these fields. Email, role, status and verification are not here.
export const profileUpdateBody = z
  .strictObject({
    name: personName,
    phone: optionalPhone,
    marketingOptIn: z.boolean(),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Change at least one field');
