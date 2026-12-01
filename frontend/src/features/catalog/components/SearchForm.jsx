import { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { cn } from '../../../lib/cn.js';
import Icon from '../../../components/ui/Icon.jsx';

export const SEARCH_DEBOUNCE_MS = 400;
const MIN_LIVE_LENGTH = 2;

const searchUrl = (q) => (q ? `/search?${new URLSearchParams({ q })}` : '/search');

/**
 * Product search box. Submitting navigates to /search?q=… (the query lives in the URL).
 * `live` (the search page): results follow the typing, once it pauses for
 * SEARCH_DEBOUNCE_MS and at least two characters are typed, replacing the history entry, so
 * there is one request per pause rather than per key press.
 */
export default function SearchForm({
  defaultValue = '',
  size = 'md',
  autoFocus,
  onSubmitted,
  live = false,
  className,
}) {
  const id = useId();
  const navigate = useNavigate();
  const [value, setValue] = useState(defaultValue);
  // Follow the URL when it changes elsewhere (back button, a suggestion link).
  const [lastDefault, setLastDefault] = useState(defaultValue);
  if (defaultValue !== lastDefault) {
    setLastDefault(defaultValue);
    setValue(defaultValue);
  }

  useEffect(() => {
    if (!live) return undefined;
    const q = value.trim().slice(0, 100);
    if (q === defaultValue || (q.length > 0 && q.length < MIN_LIVE_LENGTH)) return undefined;
    const timer = setTimeout(() => navigate(searchUrl(q), { replace: true }), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [live, value, defaultValue, navigate]);

  const onSubmit = (event) => {
    event.preventDefault();
    navigate(searchUrl(value.trim().slice(0, 100)));
    onSubmitted?.();
  };

  return (
    <form role="search" onSubmit={onSubmit} className={cn('relative', className)}>
      <label htmlFor={id} className="sr-only">
        Search products
      </label>
      <input
        id={id}
        name="q"
        type="search"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        maxLength={100}
        autoFocus={autoFocus}
        placeholder="Search products"
        autoComplete="off"
        className={cn(
          'w-full border border-stone-300 bg-white pr-11 pl-4 text-stone-900 placeholder:text-stone-500 focus:border-stone-900 focus:outline-none',
          size === 'lg' ? 'h-14 text-base' : 'h-10 text-sm',
        )}
      />
      <button
        type="submit"
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-stone-600 hover:text-stone-900"
      >
        <Icon name="search" label="Search" />
      </button>
    </form>
  );
}
