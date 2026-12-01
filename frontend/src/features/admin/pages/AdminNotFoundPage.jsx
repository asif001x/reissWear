import { Link } from 'react-router';
import { AdminEmptyState } from '../components/AdminStates.jsx';

/** Unknown /admin/* path, inside the admin layout. */
export default function AdminNotFoundPage() {
  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <title>Page not found | Admin</title>
      <AdminEmptyState
        icon="search"
        title="Page not found"
        description="This admin page does not exist (yet)."
        action={
          <Link to="/admin" className="text-sm font-medium text-brand-700 hover:underline">
            Go to the dashboard
          </Link>
        }
      />
    </div>
  );
}
