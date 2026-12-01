import { STORE_CURRENCY_SYMBOL } from '@shop/shared/constants/commerce';
import { formatMoney } from '../../../lib/formatMoney.js';

/**
 * Money in admin forms. The API stores integer minor units (ADR-004); staff type amounts in
 * the store currency, BDT, like "1250" or "1250.50" (two decimals: poisha), matching
 * `formatMoney`'s default.
 */
const DIGITS = 2;
const FACTOR = 10 ** DIGITS;

/** "1250.50" → 125050; '' → undefined; anything else (letters, 3 decimals) → NaN (a schema error). */
export function parseMoney(text) {
  const value = String(text ?? '')
    .trim()
    .replace(/,/g, '');
  if (value === '') return undefined;
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(value)) return Number.NaN;
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) * FACTOR + Number(fraction.padEnd(DIGITS, '0'));
}

/** 125050 → "1250.50" for an input field; null/undefined → ''. */
export const moneyInput = (minorUnits) =>
  minorUnits === null || minorUnits === undefined
    ? ''
    : `${Math.trunc(minorUnits / FACTOR)}.${String(minorUnits % FACTOR).padStart(DIGITS, '0')}`;

/** Label of an amount field, with the currency sign: "Price (৳)". */
export const moneyLabel = (label) => `${label} (${STORE_CURRENCY_SYMBOL})`;

/** "৳1,000 – ৳2,500", "৳1,000", or "—" without active variants. */
export function priceRange(min, max) {
  if (min === null || min === undefined) return '—';
  if (min === max || max === null || max === undefined) return formatMoney(min);
  return `${formatMoney(min)} – ${formatMoney(max)}`;
}
