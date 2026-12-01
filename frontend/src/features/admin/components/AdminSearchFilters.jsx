import { useId, useState } from 'react';
import Button from '../../../components/ui/Button.jsx';

/**
 * Search box plus filter controls above an admin table. The search is applied on submit (not on
 * every key press), so typing never fires a request per character.
 */
export default function AdminSearchFilters({
  query = '',
  onSearch,
  placeholder = 'Search',
  label = 'Search',
  hasFilters = false,
  onClear,
  children,
}) {
  const id = useId();
  const [search, setSearch] = useState(query);
  // Follow the URL when it changes elsewhere (back button, "Clear filters").
  const [lastQuery, setLastQuery] = useState(query);
  if (query !== lastQuery) {
    setLastQuery(query);
    setSearch(query);
  }

  return (
    <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-end">
      <form
        role="search"
        className="flex flex-1 items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          onSearch(search.trim());
        }}
      >
        <div className="flex-1 space-y-1">
          <label htmlFor={id} className="block text-sm font-medium text-slate-700">
            {label}
          </label>
          <input
            id={id}
            type="search"
            value={search}
            maxLength={100}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={placeholder}
            className="block h-10 w-full rounded-md border border-slate-300 px-3 text-sm focus:border-brand-600 focus:ring-1 focus:ring-brand-600 focus:outline-none"
          />
        </div>
        <Button type="submit" variant="secondary">
          Search
        </Button>
      </form>
      {children && <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">{children}</div>}
      {hasFilters && (
        <Button variant="ghost" onClick={onClear}>
          Clear filters
        </Button>
      )}
    </div>
  );
}
