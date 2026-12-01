import Spinner from '../ui/Spinner.jsx';

export default function LoadingState({ label = 'Loading…', fullPage = false }) {
  return (
    <div
      role="status"
      className={
        fullPage
          ? 'flex min-h-[50vh] items-center justify-center gap-3 text-slate-600'
          : 'flex items-center gap-3 py-6 text-slate-600'
      }
    >
      <Spinner />
      <span>{label}</span>
    </div>
  );
}
