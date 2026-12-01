import { zodResolver } from '@hookform/resolvers/zod';

/**
 * react-hook-form resolver that converts the form's raw values (strings from inputs) into the
 * API request body with `toBody`, then validates that body with the shared @shop/shared schema
 * (one contract for client and server, ADR-010). `handleSubmit` receives the validated body.
 * Field names in the form match the API's, so schema errors land on the right inputs.
 */
export const apiResolver = (schema, toBody) => (values, context, options) =>
  zodResolver(schema)(toBody(values), context, options);

/** Empty input → not sent (the API applies its default or keeps the current value). */
export const blank = (value) => {
  if (typeof value !== 'string') return value ?? undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

/** Number input: '' → undefined, otherwise a number (the schema rejects NaN and decimals). */
export const numberOrUndefined = (value) =>
  value === '' || value === null || value === undefined ? undefined : Number(value);

/** Only the fields whose value changed (deep comparison), for PATCH requests. */
export function changedFields(body, original) {
  return Object.fromEntries(
    Object.entries(body).filter(
      ([key, value]) =>
        value !== undefined && JSON.stringify(value) !== JSON.stringify(original[key]),
    ),
  );
}
