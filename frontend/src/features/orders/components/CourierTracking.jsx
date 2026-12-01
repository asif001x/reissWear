import { steadfastStatusLabel } from '@shop/shared/constants/courier';
import { formatOrderDateTime } from '../orderLabels.js';

/**
 * The parcel's courier, tracking code (and link, when the shop has a confirmed one) and the
 * statuses the courier reported, with their times. Only shown once the parcel exists.
 */
export default function CourierTracking({ courier }) {
  if (!courier) return null;
  return (
    <section aria-labelledby="courier-title" className="space-y-3 border border-stone-200 p-4">
      <h2 id="courier-title" className="font-medium">
        Delivery by {courier.name}
      </h2>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-stone-500">Tracking code</dt>
          <dd className="font-medium text-stone-900">
            {courier.trackingCode ? (
              courier.trackingUrl ? (
                <a
                  href={courier.trackingUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="underline underline-offset-4"
                >
                  {courier.trackingCode}
                </a>
              ) : (
                courier.trackingCode
              )
            ) : (
              'Not available yet'
            )}
          </dd>
        </div>
        <div>
          <dt className="text-stone-500">Courier status</dt>
          <dd className="font-medium text-stone-900">
            {courier.status ? steadfastStatusLabel(courier.status) : 'Waiting for the courier'}
          </dd>
        </div>
      </dl>
      {courier.history.length > 0 && (
        <ol aria-label="Courier updates" className="space-y-1 text-sm text-stone-600">
          {[...courier.history].reverse().map((h, index) => (
            <li key={index}>
              <span className="text-stone-900">{steadfastStatusLabel(h.status)}</span> ·{' '}
              {formatOrderDateTime(h.at)}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
