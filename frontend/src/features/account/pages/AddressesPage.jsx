import { useState } from 'react';
import { MAX_ADDRESSES } from '@shop/shared/schemas/account';
import ErrorState from '../../../components/common/ErrorState.jsx';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Drawer from '../../../components/ui/Drawer.jsx';
import Skeleton from '../../../components/ui/Skeleton.jsx';
import {
  useAddAddressMutation,
  useDeleteAddressMutation,
  useGetAddressesQuery,
  useSetDefaultAddressMutation,
  useUpdateAddressMutation,
} from '../accountApi.js';
import AddressCard from '../components/AddressCard.jsx';
import AddressForm from '../components/AddressForm.jsx';
import StoreTitle from '../../store/StoreTitle.jsx';

const linkButton =
  'text-sm text-stone-700 underline underline-offset-4 hover:text-stone-900 disabled:opacity-50';

function AddressActions({ address, onEdit, onNotice }) {
  const [confirming, setConfirming] = useState(false);
  const [remove, removal] = useDeleteAddressMutation();
  const [makeDefault, defaulting] = useSetDefaultAddressMutation();

  const run = async (action, success) => {
    const result = await action();
    onNotice(result.error ? { tone: 'error', text: result.error.message } : success);
  };

  if (confirming) {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-stone-700">Delete this address?</span>
        <button
          type="button"
          className={`${linkButton} text-red-700`}
          disabled={removal.isLoading}
          onClick={() =>
            run(() => remove(address.id), { tone: 'success', text: 'Address deleted.' })
          }
        >
          Yes, delete
        </button>
        <button type="button" className={linkButton} onClick={() => setConfirming(false)}>
          Cancel
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-4">
      <button type="button" className={linkButton} onClick={onEdit}>
        Edit
      </button>
      <button type="button" className={linkButton} onClick={() => setConfirming(true)}>
        Delete
      </button>
      {!address.isDefault && (
        <button
          type="button"
          className={linkButton}
          disabled={defaulting.isLoading}
          onClick={() =>
            run(() => makeDefault(address.id), {
              tone: 'success',
              text: 'Default address updated.',
            })
          }
        >
          Set as default
        </button>
      )}
    </div>
  );
}

export default function AddressesPage() {
  const { data: addresses, isLoading, error, refetch } = useGetAddressesQuery();
  const [editing, setEditing] = useState(null); // null | 'new' | address
  const [notice, setNotice] = useState(null);
  const [addAddress] = useAddAddressMutation();
  const [updateAddress] = useUpdateAddressMutation();
  const atLimit = addresses?.length >= MAX_ADDRESSES;

  const save = async (values) => {
    const result =
      editing === 'new'
        ? await addAddress(values)
        : await updateAddress({ id: editing.id, changes: values });
    if (!result.error) {
      setNotice({ tone: 'success', text: editing === 'new' ? 'Address added.' : 'Address saved.' });
      setEditing(null);
    }
    return result;
  };

  return (
    <div className="space-y-8">
      <StoreTitle title={`Addresses`} />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-2xl text-stone-900">Addresses</h1>
        <Button
          variant="dark"
          className="rounded-none"
          disabled={!addresses || atLimit}
          onClick={() => {
            setNotice(null);
            setEditing('new');
          }}
        >
          Add address
        </Button>
      </div>

      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      {atLimit && (
        <p className="text-sm text-stone-600">
          You can save up to {MAX_ADDRESSES} addresses. Delete one to add another.
        </p>
      )}

      {isLoading && (
        <div role="status" className="grid gap-4 sm:grid-cols-2">
          <span className="sr-only">Loading addresses…</span>
          <Skeleton className="h-48" />
          <Skeleton className="h-48" />
        </div>
      )}
      {error && <ErrorState title="Couldn't load addresses" error={error} onRetry={refetch} />}
      {addresses?.length === 0 && (
        <div className="border border-dashed border-stone-300 px-6 py-12 text-center">
          <p className="font-display text-xl text-stone-900">No saved addresses</p>
          <p className="mt-2 text-sm text-stone-600">Add one now to speed up checkout later.</p>
        </div>
      )}
      {addresses?.length > 0 && (
        <ul className="grid gap-4 sm:grid-cols-2">
          {addresses.map((address) => (
            <li key={address.id}>
              <AddressCard
                address={address}
                actions={
                  <AddressActions
                    address={address}
                    onNotice={setNotice}
                    onEdit={() => {
                      setNotice(null);
                      setEditing(address);
                    }}
                  />
                }
              />
            </li>
          ))}
        </ul>
      )}

      <Drawer
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Add address' : 'Edit address'}
      >
        {editing !== null && (
          <AddressForm
            key={editing === 'new' ? 'new' : editing.id}
            address={editing === 'new' ? null : editing}
            onSubmit={save}
            onCancel={() => setEditing(null)}
          />
        )}
      </Drawer>
    </div>
  );
}
