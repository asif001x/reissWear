import Badge from '../../../components/ui/Badge.jsx';
import { countryName } from '../../../lib/countries.js';

/** Read-only postal address block. */
export function AddressLines({ address }) {
  return (
    <address className="text-sm leading-relaxed text-stone-700 not-italic">
      <span className="font-medium text-stone-900">{address.fullName}</span>
      <br />
      {address.line1}
      {address.line2 && (
        <>
          <br />
          {address.line2}
        </>
      )}
      {address.area && (
        <>
          <br />
          {address.area}
        </>
      )}
      <br />
      {address.city}, {address.state}
      {address.postalCode ? ` ${address.postalCode}` : ''}
      <br />
      {countryName(address.country)}
      <br />
      <span className="text-stone-500">{address.phone}</span>
    </address>
  );
}

export default function AddressCard({ address, actions }) {
  return (
    <article
      aria-label={`Address: ${address.line1}`}
      className="flex h-full flex-col justify-between gap-5 border border-stone-200 p-5"
    >
      <div className="space-y-3">
        {address.isDefault && <Badge tone="muted">Default</Badge>}
        <AddressLines address={address} />
      </div>
      {actions}
    </article>
  );
}
