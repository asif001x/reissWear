import Breadcrumbs from '../../../components/ui/Breadcrumbs.jsx';

/** Page title block: breadcrumbs, heading, description and page-level actions. */
export default function AdminPageHeader({ title, description, breadcrumbs, actions, children }) {
  return (
    <div className="mb-6 space-y-3">
      <title>{`${title} | Admin`}</title>
      {breadcrumbs && <Breadcrumbs items={breadcrumbs} />}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight break-words text-slate-900">
            {title}
          </h1>
          {description && <p className="max-w-2xl text-sm text-slate-600">{description}</p>}
          {children}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}
