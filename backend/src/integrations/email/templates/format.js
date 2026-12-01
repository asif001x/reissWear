import {
  PAYMENT_METHOD_KINDS,
  PAYMENT_STATUSES,
  STORE_CURRENCY,
  STORE_LOCALE,
} from '@shop/shared/constants/commerce';

const formatters = new Map();

function formatterFor(currency, fractionDigits) {
  const key = `${currency}|${fractionDigits ?? ''}`;
  if (!formatters.has(key)) {
    formatters.set(
      key,
      new Intl.NumberFormat(STORE_LOCALE, {
        style: 'currency',
        currency,
        // ৳1,250 for the store currency; any other currency shows its ISO code ("USD 38").
        currencyDisplay: currency === STORE_CURRENCY ? 'narrowSymbol' : 'code',
        ...(fractionDigits !== undefined && { maximumFractionDigits: fractionDigits }),
      }),
    );
  }
  return formatters.get(key);
}

/**
 * Integer minor units → "৳1,250" / "৳1,250.50" (the same rules as the SPA's formatMoney).
 * @param {number} minorUnits
 * @param {string} [currency] the currency the amount was stored with (an order's totals)
 */
export function formatMoney(minorUnits, currency = STORE_CURRENCY) {
  const formatter = formatterFor(currency);
  const digits = formatter.resolvedOptions().maximumFractionDigits;
  const value = minorUnits / 10 ** digits;
  if (Number.isInteger(value)) return formatterFor(currency, 0).format(value);
  return formatter.format(value);
}

/** Customer-facing payment status (the same words as the storefront). */
export const PAYMENT_STATUS_TEXT = Object.freeze({
  [PAYMENT_STATUSES.UNPAID]: 'Unpaid',
  [PAYMENT_STATUSES.SUBMITTED]: 'Awaiting verification',
  [PAYMENT_STATUSES.UNDER_REVIEW]: 'Under review',
  [PAYMENT_STATUSES.REJECTED]: 'Payment rejected',
  [PAYMENT_STATUSES.PAID]: 'Paid',
  [PAYMENT_STATUSES.VOIDED]: 'Not charged',
  [PAYMENT_STATUSES.REFUNDED]: 'Refunded',
});

export const paymentStatusText = (status, kind) => {
  if (status === PAYMENT_STATUSES.UNPAID && kind === PAYMENT_METHOD_KINDS.CASH_ON_DELIVERY) {
    return 'Pay on delivery';
  }
  return PAYMENT_STATUS_TEXT[status] ?? status;
};
