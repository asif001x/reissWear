import { useSearchParams } from 'react-router';

/**
 * Page and filters of an admin list, kept in the URL (CLAUDE.md: filters, sort and page live in
 * the URL). Changing a filter returns to the first page.
 * @param {string[]} keys filter names read from the query string
 */
export function useListParams(keys) {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const filters = Object.fromEntries(keys.map((key) => [key, params.get(key) ?? '']));

  const update = (changes) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    next.delete('page');
    setParams(next);
  };
  const hrefFor = (target) => {
    const next = new URLSearchParams(params);
    next.set('page', String(target));
    return `?${next}`;
  };
  /** Clears the filters; other parameters (e.g. the view) are kept. */
  const clear = () => {
    const next = new URLSearchParams(params);
    for (const key of [...keys, 'page']) next.delete(key);
    setParams(next);
  };

  return {
    params,
    page,
    filters,
    update,
    hrefFor,
    clear,
    hasFilters: keys.some((key) => filters[key]),
  };
}
