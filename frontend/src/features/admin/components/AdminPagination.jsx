import { Link } from 'react-router';
import Icon from '../../../components/ui/Icon.jsx';
import { cn } from '../../../lib/cn.js';

const control =
  'inline-flex h-9 items-center gap-1 rounded-md border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50';

/** Previous/next link, or a disabled-looking span (not focusable) when there is no page. */
export function PageControl({ to, rel, onClick, children }) {
  if (!to && !onClick) {
    return (
      <span className={cn(control, 'pointer-events-none opacity-40')} aria-disabled="true">
        {children}
      </span>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={control}>
        {children}
      </button>
    );
  }
  return (
    <Link to={to} rel={rel} className={control}>
      {children}
    </Link>
  );
}

/** Page-number pagination for the API `meta` ({ page, totalPages, total }); pages live in the URL. */
export default function AdminPagination({ pagination, hrefFor, noun = 'results' }) {
  if (!pagination || !pagination.total) return null;
  const { page, totalPages, total } = pagination;
  return (
    <nav
      aria-label="Pagination"
      className="flex flex-col items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 sm:flex-row"
    >
      <p className="text-sm text-slate-600">
        {total} {noun} · Page {page} of {Math.max(totalPages, 1)}
      </p>
      <div className="flex gap-2">
        <PageControl to={page > 1 ? hrefFor(page - 1) : null} rel="prev">
          <Icon name="chevronLeft" className="size-4" />
          Previous
        </PageControl>
        <PageControl to={page < totalPages ? hrefFor(page + 1) : null} rel="next">
          Next
          <Icon name="chevronRight" className="size-4" />
        </PageControl>
      </div>
    </nav>
  );
}
