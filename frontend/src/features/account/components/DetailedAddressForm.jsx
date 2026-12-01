import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { addressBody } from '@shop/shared/schemas/account';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Checkbox from '../../../components/ui/Checkbox.jsx';
import { applyServerErrors } from '../../../lib/formErrors.js';
import { ADDRESS_FIELDS } from '../addressFields.js';
import AddressFields from './AddressFields.jsx';

const FIELDS = ADDRESS_FIELDS;
const EMPTY = Object.fromEntries(FIELDS.map((f) => [f, '']));

/**
 * The detailed (international) add/edit form, for addresses outside the simple Bangladesh
 * format (any country, postal code, second line). `onSubmit(values)` returns the RTK Query result so API validation errors
 * land next to their fields. Raw values are sent: the API normalises them itself.
 */
export default function DetailedAddressForm({ address, onSubmit, onCancel }) {
  const isEdit = Boolean(address);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(addressBody, undefined, { raw: true }),
    defaultValues: address
      ? { ...EMPTY, ...Object.fromEntries(FIELDS.map((f) => [f, address[f] ?? ''])) }
      : { ...EMPTY, isDefault: false },
  });

  const submit = async (values) => {
    const result = await onSubmit(values);
    if (result?.error) {
      const handled = applyServerErrors(result.error, setError, FIELDS);
      if (!handled) setError('root', { message: result.error.message });
    }
  };

  return (
    <form noValidate onSubmit={handleSubmit(submit)} className="space-y-4">
      {errors.root && <Alert tone="error">{errors.root.message}</Alert>}
      <AddressFields register={register} errors={errors} />
      {!isEdit && <Checkbox {...register('isDefault')}>Make this my default address</Checkbox>}
      <div className="flex gap-3 pt-2">
        <Button type="submit" variant="dark" loading={isSubmitting} className="rounded-none">
          {isEdit ? 'Save address' : 'Add address'}
        </Button>
        <Button variant="secondary" onClick={onCancel} className="rounded-none">
          Cancel
        </Button>
      </div>
    </form>
  );
}
