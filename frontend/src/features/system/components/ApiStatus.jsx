import ErrorState from '../../../components/common/ErrorState.jsx';
import LoadingState from '../../../components/common/LoadingState.jsx';
import { useGetApiInfoQuery } from '../systemApi.js';

/** Shows whether the SPA can reach the API (GET /api/v1). Real request, real result. */
export default function ApiStatus() {
  const { data, error, isLoading, refetch } = useGetApiInfoQuery();

  if (isLoading) return <LoadingState label="Checking API connection…" />;
  if (error) return <ErrorState title="API unavailable" error={error} onRetry={refetch} />;

  return (
    <p role="status" className="text-sm text-green-700">
      API connected ({data.name} {data.version})
    </p>
  );
}
