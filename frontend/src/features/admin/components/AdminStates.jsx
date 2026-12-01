import { useDispatch } from 'react-redux';
import { Link } from 'react-router';
import ErrorState from '../../../components/common/ErrorState.jsx';
import Button from '../../../components/ui/Button.jsx';
import Icon from '../../../components/ui/Icon.jsx';
import Skeleton from '../../../components/ui/Skeleton.jsx';
import { authApi } from '../../auth/authApi.js';

export function AdminEmptyState({ icon = 'list', title, description, action }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <span className="flex size-11 items-center justify-center rounded-full bg-slate-100 text-slate-500">
        <Icon name={icon} />
      </span>
      <div className="space-y-1">
        <p className="font-medium text-slate-900">{title}</p>
        {description && <p className="max-w-md text-sm text-slate-600">{description}</p>}
      </div>
      {action}
    </div>
  );
}

/** Table-shaped skeleton with an accessible status. */
export function AdminLoadingState({ label = 'Loading…', rows = 5 }) {
  return (
    <div role="status" className="space-y-3 p-5">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-9 rounded-md bg-slate-200/70" />
      ))}
    </div>
  );
}

/**
 * Shown when the signed-in staff member lacks a permission (in the UI, or the API answered
 * 403). Permissions can change while signed in, so it offers to reload them.
 */
export function AdminForbidden({ message = 'Your role does not include access to this page.' }) {
  const dispatch = useDispatch();
  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <title>Access denied | Admin</title>
      <AdminEmptyState
        icon="shield"
        title="You don't have access"
        description={`${message} Ask a Super Admin if you need it.`}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => dispatch(authApi.util.invalidateTags(['Session']))}
            >
              Reload my permissions
            </Button>
            <Link
              to="/admin"
              className="inline-flex h-8 items-center rounded-md px-3 text-sm font-medium text-brand-700 hover:bg-brand-50"
            >
              Go to the dashboard
            </Link>
          </div>
        }
      />
    </div>
  );
}

/** API error view: 403 → access state, 404 → `notFound` view, otherwise a retryable error. */
export function AdminErrorState({ error, onRetry, title = 'Could not load this page', notFound }) {
  if (error?.status === 403) return <AdminForbidden message={error.message} />;
  if (error?.status === 404 && notFound) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <AdminEmptyState
          icon="search"
          title={notFound.title}
          description={notFound.description}
          action={notFound.action}
        />
      </div>
    );
  }
  return <ErrorState title={title} error={error} onRetry={onRetry} />;
}
