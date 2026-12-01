import Alert from '../ui/Alert.jsx';
import Button from '../ui/Button.jsx';

/**
 * Standard error view. Accepts the normalised API error ({ message, requestId })
 * so support can trace a failure by its request id.
 */
export default function ErrorState({
  title = 'Something went wrong',
  error,
  message = error?.message,
  onRetry,
}) {
  return (
    <Alert tone="error" title={title}>
      {message && <p>{message}</p>}
      {error?.requestId && <p className="mt-1 text-xs opacity-80">Reference: {error.requestId}</p>}
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-3" onClick={onRetry}>
          Try again
        </Button>
      )}
    </Alert>
  );
}
