/** Whole-number discount percentage, or 0 when there is no compare-at price above the price. */
export const discountPercent = (price, compareAtPrice) =>
  compareAtPrice > price ? Math.round(((compareAtPrice - price) / compareAtPrice) * 100) : 0;
