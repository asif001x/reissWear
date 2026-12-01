import { Link } from 'react-router';

// Rendered inside a layout's <main>, so the root is a plain container.
export default function NotFoundPage() {
  return (
    <div className="mx-auto max-w-xl space-y-3 px-6 py-24 text-center">
      <title>Page not found</title>
      <p className="text-sm font-semibold text-brand-600">404</p>
      <h1 className="font-display text-3xl">Page not found</h1>
      <p className="text-stone-600">The page you are looking for does not exist.</p>
      <Link to="/" className="inline-block text-sm font-medium text-brand-700 hover:underline">
        Go to the homepage
      </Link>
    </div>
  );
}
