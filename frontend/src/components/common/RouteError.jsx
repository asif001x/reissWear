import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import ErrorState from './ErrorState.jsx';
import NotFoundPage from './NotFoundPage.jsx';

/** Router errorElement: 404s from the router, failed lazy imports, render errors. */
export default function RouteError() {
  const error = useRouteError();

  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;

  if (import.meta.env.DEV) {
    console.error(error);
  }

  return (
    <main className="mx-auto max-w-xl space-y-4 p-6">
      <ErrorState message="This page could not be displayed. Please try again." />
      <Link to="/" className="text-sm font-medium text-brand-700 hover:underline">
        Go to the homepage
      </Link>
    </main>
  );
}
