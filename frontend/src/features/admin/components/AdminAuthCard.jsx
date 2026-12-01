import { config } from '../../../lib/config.js';

/** Centred card for the public admin pages (sign-in, accept invitation). No store layout. */
export default function AdminAuthCard({ title, description, footer, children }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
      <title>{`${title} | ${config.appName} Admin`}</title>
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-md bg-brand-600 text-sm font-bold text-white">
            {config.appName.slice(0, 1)}
          </span>
          <span className="text-sm font-semibold text-slate-900">{config.appName} Admin</span>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-8 shadow-sm sm:px-8">
          <div className="mb-6 space-y-1.5">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
            {description && <p className="text-sm text-slate-600">{description}</p>}
          </div>
          {children}
        </div>
        {footer && <div className="mt-6 text-center text-sm text-slate-600">{footer}</div>}
      </div>
    </main>
  );
}
