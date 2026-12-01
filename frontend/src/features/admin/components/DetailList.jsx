/** Label/value pairs: `items` = [{ label, value }] (empty values show an em dash). */
export default function DetailList({ items }) {
  return (
    <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
      {items.map(({ label, value }) => (
        <div key={label} className="min-w-0 space-y-1">
          <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</dt>
          <dd className="text-sm break-words text-slate-900">{value || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
