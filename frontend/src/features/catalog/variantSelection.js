/**
 * Variant choice on the product page, checked only against the variants the API returned
 * (active ones; inactive variants are never sent). A selection maps option name → value; the
 * chosen variant is the one whose option values equal it. A value is offered only if some
 * real variant has it together with the other values already chosen, so a combination that
 * does not exist can never be selected.
 */

const matches = (variant, selection, except) =>
  Object.entries(selection).every(
    ([name, value]) =>
      name === except || value === undefined || variant.optionValues[name] === value,
  );

/** The variant matching every option, or null (also when an option is still unchosen). */
export function findVariant(product, selection) {
  if (!product.options.length) return product.variants[0] ?? null;
  if (product.options.some((o) => selection[o.name] === undefined)) return null;
  return product.variants.find((v) => matches(v, selection)) ?? null;
}

export const findVariantBySku = (product, sku) =>
  (sku && product.variants.find((v) => v.sku === sku)) || null;

/** Start from `sku` if it is one of the product's variants, else the first one in stock. */
export function initialSelection(product, sku) {
  const variant =
    findVariantBySku(product, sku) ??
    product.variants.find((v) => v.availability !== 'out_of_stock') ??
    product.variants[0];
  return variant ? { ...variant.optionValues } : {};
}

/**
 * For each value of `optionName`: whether a variant exists with it and the other chosen
 * values (`exists`), and whether such a variant can be bought (`inStock`).
 */
export function valueStates(product, selection, optionName) {
  const option = product.options.find((o) => o.name === optionName);
  return (option?.values ?? []).map((value) => {
    const candidates = product.variants.filter(
      (v) => v.optionValues[optionName] === value && matches(v, selection, optionName),
    );
    return {
      value,
      exists: candidates.length > 0,
      inStock: candidates.some((v) => v.availability !== 'out_of_stock'),
    };
  });
}

/**
 * Choosing `value` for `optionName`. If the other chosen values no longer form a real variant
 * with it, they are replaced by those of a variant that has it (in stock if possible).
 */
export function selectValue(product, selection, optionName, value) {
  const next = { ...selection, [optionName]: value };
  if (findVariant(product, next)) return next;
  const withValue = product.variants.filter((v) => v.optionValues[optionName] === value);
  const fallback = withValue.find((v) => v.availability !== 'out_of_stock') ?? withValue[0];
  return fallback ? { ...fallback.optionValues } : selection;
}
