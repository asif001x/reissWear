import { Link } from 'react-router';
import { cn } from '../../lib/cn.js';
import Icon from './Icon.jsx';

const linkClass =
  'inline-flex h-10 items-center gap-1 border border-stone-300 px-3 text-sm font-medium hover:border-stone-900';

/** Previous/next pagination. `hrefFor(page)` builds each link so the page stays in the URL. */
export default function Pagination({ page, totalPages, hrefFor }) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="Pagination" className="flex items-center justify-center gap-4">
      {page > 1 ? (
        <Link to={hrefFor(page - 1)} className={linkClass} rel="prev">
          <Icon name="chevronLeft" className="size-4" />
          Previous
        </Link>
      ) : (
        <span className={cn(linkClass, 'pointer-events-none opacity-40')} aria-hidden="true">
          <Icon name="chevronLeft" className="size-4" />
          Previous
        </span>
      )}
      <p className="text-sm text-stone-600">
        Page {page} of {totalPages}
      </p>
      {page < totalPages ? (
        <Link to={hrefFor(page + 1)} className={linkClass} rel="next">
          Next
          <Icon name="chevronRight" className="size-4" />
        </Link>
      ) : (
        <span className={cn(linkClass, 'pointer-events-none opacity-40')} aria-hidden="true">
          Next
          <Icon name="chevronRight" className="size-4" />
        </span>
      )}
    </nav>
  );
}
