/** Query parameters without empty values (the API rejects unknown or empty filters). */
export const cleanParams = (params = {}) =>
  Object.fromEntries(
    Object.entries(params).filter(
      ([, value]) => value !== undefined && value !== null && value !== '',
    ),
  );

/** List responses: `data` is the array, the envelope `meta` is the pagination. */
export const toPage = (items, meta) => ({
  items: items ?? [],
  pagination: meta?.pagination ?? null,
});
