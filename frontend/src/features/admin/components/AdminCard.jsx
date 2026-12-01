import { cn } from '../../../lib/cn.js';

/** White panel with an optional heading row. `flush` removes the body padding (tables). */
export default function AdminCard({ title, description, actions, flush, className, children }) {
  return (
    <section className={cn('rounded-xl border border-slate-200 bg-white shadow-sm', className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="space-y-0.5">
            {title && <h2 className="text-base font-semibold text-slate-900">{title}</h2>}
            {description && <p className="text-sm text-slate-600">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className={flush ? undefined : 'px-5 py-4'}>{children}</div>
    </section>
  );
}
