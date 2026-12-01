import { Link } from 'react-router';
import ErrorState from '../../../components/common/ErrorState.jsx';
import LoadingState from '../../../components/common/LoadingState.jsx';
import { useSession } from '../../auth/useSession.js';
import { useGetAddressesQuery } from '../accountApi.js';
import { AddressLines } from '../components/AddressCard.jsx';
import StoreTitle from '../../store/StoreTitle.jsx';

const panel = 'space-y-4 border border-stone-200 p-6';
const heading = 'text-xs font-semibold tracking-[0.18em] text-stone-900 uppercase';
const action = 'inline-block text-sm font-medium text-stone-900 underline underline-offset-4';

export default function AccountOverviewPage() {
  const { user } = useSession();
  const addresses = useGetAddressesQuery();
  const defaultAddress = addresses.data?.find((a) => a.isDefault);

  return (
    <div className="space-y-8">
      <StoreTitle title={`Your account`} />
      <h1 className="font-display text-2xl text-stone-900">Overview</h1>
      <div className="grid gap-6 md:grid-cols-2">
        <section aria-labelledby="overview-details" className={panel}>
          <h2 id="overview-details" className={heading}>
            Your details
          </h2>
          <dl className="space-y-2 text-sm">
            <div>
              <dt className="text-stone-500">Name</dt>
              <dd className="text-stone-900">{user.name}</dd>
            </div>
            <div>
              <dt className="text-stone-500">Email</dt>
              <dd className="text-stone-900">
                {user.email}{' '}
                {user.emailVerified && <span className="text-brand-700">(confirmed)</span>}
              </dd>
            </div>
          </dl>
          <Link to="/account/profile" className={action}>
            Edit profile or change password
          </Link>
        </section>

        <section aria-labelledby="overview-address" className={panel}>
          <h2 id="overview-address" className={heading}>
            Default address
          </h2>
          {addresses.isLoading && <LoadingState label="Loading addresses…" />}
          {addresses.error && (
            <ErrorState
              title="Couldn't load addresses"
              error={addresses.error}
              onRetry={addresses.refetch}
            />
          )}
          {addresses.data &&
            (defaultAddress ? (
              <AddressLines address={defaultAddress} />
            ) : (
              <p className="text-sm text-stone-600">You haven&apos;t saved an address yet.</p>
            ))}
          <Link to="/account/addresses" className={action}>
            Manage addresses
          </Link>
        </section>
      </div>
      <p className="text-sm text-stone-500">Order history will appear here once checkout opens.</p>
    </div>
  );
}
