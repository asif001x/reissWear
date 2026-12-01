import { useState } from 'react';
import { findDistrict } from '@shop/shared/constants/bdLocations';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Checkbox from '../../../components/ui/Checkbox.jsx';
import Input from '../../../components/ui/Input.jsx';
import { useSession } from '../../auth/useSession.js';
import SimpleAddressForm from '../../checkout/components/SimpleAddressForm.jsx';
import { EMPTY_CONTACT, contactErrors, toAddress } from '../../checkout/contact.js';
import DetailedAddressForm from './DetailedAddressForm.jsx';

/**
 * A saved Bangladeshi address in the checkout's simple form (name, mobile, address, district,
 * upazila/thana), or null when it does not fit (another country or an unknown district): those
 * keep the detailed form so nothing is lost. A second address line joins the address.
 */
function toContact(address) {
  if (!address) return { ...EMPTY_CONTACT };
  const district = address.country === 'BD' ? findDistrict(address.city) : null;
  if (!district) return null;
  const upazila = district.upazilas.some(([name]) => name === address.area) ? address.area : '';
  return {
    fullName: address.fullName ?? '',
    phone: address.phone ?? '',
    line1: [address.line1, address.line2].filter(Boolean).join(', '),
    district: district.name,
    upazila,
  };
}

/**
 * Add/edit an address the same way as at checkout: name, mobile, address, district and
 * upazila/thana (Bangladesh), with the account email shown for reference (order emails go to
 * the account). `onSubmit(values)` returns the RTK Query result; API errors are shown above.
 * Addresses saved in another format open in the detailed form instead.
 */
export default function AddressForm({ address, onSubmit, onCancel }) {
  const isEdit = Boolean(address);
  const initial = toContact(address);
  const { user } = useSession();
  const [contact, setContact] = useState(initial ?? EMPTY_CONTACT);
  const [touched, setTouched] = useState({});
  const [showAll, setShowAll] = useState(false);
  const [isDefault, setIsDefault] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState(null);

  if (initial === null) {
    return (
      <div className="space-y-4">
        <Alert tone="info">
          This address was saved in the detailed format (another country or a full postal address),
          so it opens in the detailed form.
        </Alert>
        <DetailedAddressForm address={address} onSubmit={onSubmit} onCancel={onCancel} />
      </div>
    );
  }

  const submit = async (event) => {
    event.preventDefault();
    setShowAll(true);
    setServerError(null);
    const values = toAddress(contact);
    if (!values || Object.keys(contactErrors(contact)).length) return;
    setSubmitting(true);
    const result = await onSubmit(
      isEdit
        ? // The second line was joined into the address above: clear it.
          { ...values, line2: '' }
        : { ...values, isDefault },
    );
    setSubmitting(false);
    if (result?.error) {
      const fieldMessages = (result.error.details ?? []).map((d) => d.message).filter(Boolean);
      setServerError(fieldMessages.length ? fieldMessages.join(' ') : result.error.message);
    }
  };

  return (
    <form noValidate onSubmit={submit} className="space-y-4">
      {serverError && <Alert tone="error">{serverError}</Alert>}
      <SimpleAddressForm
        value={contact}
        onChange={setContact}
        touched={touched}
        onTouch={(field) => setTouched((t) => ({ ...t, [field]: true }))}
        showAll={showAll}
      />
      {user?.email && (
        <Input
          label="ইমেইল"
          type="email"
          value={user.email}
          readOnly
          disabled
          hint="অর্ডারের আপডেট আপনার অ্যাকাউন্টের এই ইমেইলে যাবে।"
        />
      )}
      {!isEdit && (
        <Checkbox checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)}>
          Make this my default address
        </Checkbox>
      )}
      <div className="flex gap-3 pt-2">
        <Button type="submit" variant="dark" loading={submitting} className="rounded-none">
          {isEdit ? 'Save address' : 'Add address'}
        </Button>
        <Button variant="secondary" onClick={onCancel} className="rounded-none">
          Cancel
        </Button>
      </div>
    </form>
  );
}
