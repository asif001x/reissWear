import { Link } from 'react-router';
import Skeleton from '../../../components/ui/Skeleton.jsx';
import { cn } from '../../../lib/cn.js';
import { CARD_SURFACE } from './surface.js';

/** Dashboard panel: title, optional "view all" link or controls, then the body. */
export function Widget({ title, description, link, actions, className, children }) {
  return (
    <section className={cn('flex min-w-0 flex-col', CARD_SURFACE, className)}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5 pb-4">
        <div className="min-w-0 space-y-0.5">
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">{title}</h2>
          {description && <p className="text-sm text-slate-500">{description}</p>}
        </div>
        {actions}
        {link && (
          <Link
            to={link.to}
            className="shrink-0 text-sm font-medium text-brand-700 hover:underline"
          >
            {link.label}
          </Link>
        )}
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </section>
  );
}

/** Loading rows with an accessible status. */
export function WidgetLoading({ label, rows = 4, className }) {
  return (
    <div role="status" className={cn('space-y-3 px-5 pb-5', className)}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-9 rounded-md bg-slate-200/70" />
      ))}
    </div>
  );
}

/** A widget whose request failed; the rest of the dashboard keeps working. */
export function WidgetError({ what, onRetry }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 px-5 pb-5 text-sm text-slate-600"
    >
      <span>{what} could not be loaded.</span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="font-medium text-brand-700 hover:underline"
        >
          Try again
        </button>
      )}
    </div>
  );
}

/** Nothing to show yet (a real empty result, not an error). */
export function WidgetEmpty({ children }) {
  return <p className="px-5 pb-5 text-sm text-slate-600">{children}</p>;
}
