import { describe, expect, it } from 'vitest';
import { STORE_CURRENCY } from '@shop/shared/constants/commerce';
import { formatMoney } from './formatMoney.js';

describe('formatMoney', () => {
  it('formats minor units in the store currency, BDT, with the taka sign', () => {
    expect(STORE_CURRENCY).toBe('BDT');
    expect(formatMoney(129950)).toBe('৳1,299.50');
    expect(formatMoney(5, 'BDT')).toBe('৳0.05');
  });

  it('drops the decimals for whole amounts', () => {
    expect(formatMoney(125000)).toBe('৳1,250');
    expect(formatMoney(18900000)).toBe('৳189,000');
    expect(formatMoney(0)).toBe('৳0');
  });

  it('never shows USD (or another currency) as taka: historical amounts show their ISO code', () => {
    const plain = (s) => s.replace(/\s/g, ' ');
    expect(plain(formatMoney(8100, 'USD'))).toBe('USD 81');
    expect(plain(formatMoney(12999, 'USD'))).toBe('USD 129.99');
  });

  it('respects zero-decimal currencies', () => {
    expect(formatMoney(5000, 'JPY', 'en-US').replace(/\s/g, ' ')).toBe('JPY 5,000');
  });
});
