import { Component } from 'react';
import ErrorState from './ErrorState.jsx';

/**
 * Last-resort boundary for render errors outside the router (route errors are handled
 * by RouteError). Error-tracking (Sentry) hooks in at componentDidCatch in Phase 10.
 */
export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    if (import.meta.env.DEV) {
      console.error('Unhandled render error', error, info.componentStack);
    }
  }

  render() {
    if (this.state.error) {
      return (
        this.props.fallback ?? (
          <main className="mx-auto max-w-xl p-6">
            <ErrorState
              message="The page failed to load. Please refresh to try again."
              onRetry={() => window.location.reload()}
            />
          </main>
        )
      );
    }
    return this.props.children;
  }
}
