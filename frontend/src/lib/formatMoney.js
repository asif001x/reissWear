import {
  STORE_CURRENCY,
  STORE_CURRENCY_SYMBOL,
  STORE_LOCALE,
} from '@shop/shared/constants/commerce';

const formatters = new Map();

function formatterFor(locale, currency, fractionDigits) {
  const key = `${locale}|${currency}|${fractionDigits ?? ''}`;
  if (!formatters.has(key)) {
    formatters.set(
      key,
      new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        // The store currency shows its sign (৳1,250). Any other currency, such as an order
        // placed while the store used USD, shows its ISO code ("USD 38"): never a bare "$" or
        // anything that could be read as taka.
        currencyDisplay: currency === STORE_CURRENCY ? 'narrowSymbol' : 'code',
        ...(fractionDigits !== undefined && { maximumFractionDigits: fractionDigits }),
      }),
    );
  }
  return formatters.get(key);
}

/**
 * Formats integer minor units as a currency string. The only place money is converted for
 * display (CONVENTIONS.md §4): never divide by 100 inline. Pass the currency an amount was
 * stored with (an order's `totals.currency`); it defaults to the store currency (BDT).
 * @param {number} minorUnits
 * @param {string} [currency]
 * @param {string} [locale]
 */
export function formatMoney(minorUnits, currency = STORE_CURRENCY, locale = STORE_LOCALE) {
  const formatter = formatterFor(locale, currency);
  const digits = formatter.resolvedOptions().maximumFractionDigits;
  const value = minorUnits / 10 ** digits;
  // Whole amounts read cleaner without ".00" (৳1,250 rather than ৳1,250.00).
  if (Number.isInteger(value)) return formatterFor(locale, currency, 0).format(value);
  return formatter.format(value);
}

const compactNumber = new Intl.NumberFormat('en', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

/**
 * Short form for chart axes: "৳12.5K", "৳1.2M". Store currency only (axes never mix
 * currencies); use `formatMoney` wherever the exact amount matters.
 * @param {number} minorUnits
 */
export function formatMoneyCompact(minorUnits) {
  const digits = formatterFor(STORE_LOCALE, STORE_CURRENCY).resolvedOptions().maximumFractionDigits;
  const value = minorUnits / 10 ** digits;
  const sign = value < 0 ? '-' : '';
  return `${sign}${STORE_CURRENCY_SYMBOL}${compactNumber.format(Math.abs(value))}`;
}
