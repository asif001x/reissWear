import { BD_DISTRICTS, findDistrict } from '@shop/shared/constants/bdLocations';
import Input from '../../../components/ui/Input.jsx';
import Select from '../../../components/ui/Select.jsx';
import { contactErrors } from '../contact.js';

/**
 * Name, mobile, address, then delivery area (the store's delivery options), district and
 * upazila/thana, in Bangla, like the usual Bangladeshi order form. `areaSelect` is the delivery
 * option dropdown (rendered in the same row). Errors show once a field was left or after the
 * order button was pressed (`showAll`). Also the address book's form (without `areaSelect`).
 */
export default function SimpleAddressForm({
  value,
  onChange,
  touched,
  onTouch,
  showAll,
  areaSelect,
}) {
  const errors = contactErrors(value);
  const errorOf = (field) => (showAll || touched[field] ? errors[field] : undefined);
  const set = (field) => (e) => {
    const next = { ...value, [field]: e.target.value };
    if (field === 'district') next.upazila = '';
    onChange(next);
  };
  const district = findDistrict(value.district);

  return (
    <div className="space-y-4" role="group" aria-label="ডেলিভারির তথ্য">
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="আপনার নাম"
          placeholder="আপনার নাম লিখুন"
          autoComplete="name"
          value={value.fullName}
          onChange={set('fullName')}
          onBlur={() => onTouch('fullName')}
          error={errorOf('fullName')}
        />
        <Input
          label="আপনার মোবাইল"
          placeholder="আপনার মোবাইল লিখুন"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={value.phone}
          onChange={set('phone')}
          onBlur={() => onTouch('phone')}
          error={errorOf('phone')}
        />
      </div>
      <Input
        label="আপনার ঠিকানা"
        placeholder="আপনার ঠিকানা লিখুন"
        autoComplete="street-address"
        value={value.line1}
        onChange={set('line1')}
        onBlur={() => onTouch('line1')}
        error={errorOf('line1')}
      />
      <div className={`grid gap-4 ${areaSelect ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        {areaSelect}
        <Select
          label="Select District"
          value={value.district}
          onChange={set('district')}
          onBlur={() => onTouch('district')}
          error={errorOf('district')}
        >
          <option value="">Select One</option>
          {BD_DISTRICTS.map((d) => (
            <option key={d.name} value={d.name}>
              {d.bn} ({d.name})
            </option>
          ))}
        </Select>
        <Select
          label="Select Upazila"
          value={value.upazila}
          onChange={set('upazila')}
          onBlur={() => onTouch('upazila')}
          error={errorOf('upazila')}
          disabled={!district}
        >
          <option value="">Select One</option>
          {(district?.upazilas ?? []).map(([name, bn]) => (
            <option key={name} value={name}>
              {bn} ({name})
            </option>
          ))}
        </Select>
      </div>
    </div>
  );
}
