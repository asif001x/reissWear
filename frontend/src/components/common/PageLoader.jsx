import LoadingState from './LoadingState.jsx';

/** Full-page loader shown while a lazy route chunk loads. */
export default function PageLoader() {
  return <LoadingState fullPage />;
}
