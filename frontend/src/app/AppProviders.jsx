import { Provider } from 'react-redux';
import ErrorBoundary from '../components/common/ErrorBoundary.jsx';

export default function AppProviders({ store, children }) {
  return (
    <ErrorBoundary>
      <Provider store={store}>{children}</Provider>
    </ErrorBoundary>
  );
}
