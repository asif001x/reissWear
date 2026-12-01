import { useId } from 'react';
import Input from '../../../components/ui/Input.jsx';
import { countryOptions } from '../../../lib/countries.js';

/**
 * The address inputs (address book and checkout), for a react-hook-form form. Not tied to one
 * country: state is "state, region or division", city is "city or district", and area and
 * postal code are optional.
 */
export default function AddressFields({ register, errors }) {
  const countryId = useId();
  return (
    <>
      <Input
        label="Full name"
        autoComplete="name"
        error={errors.fullName?.message}
        {...register('fullName')}
      />
      <Input
        label="Phone"
        type="tel"
        autoComplete="tel"
        hint="Include the country code if you are outside the store's country."
        error={errors.phone?.message}
        {...register('phone')}
      />
      <Input
        label="Street address"
        autoComplete="address-line1"
        error={errors.line1?.message}
        {...register('line1')}
      />
      <Input
        label="Apartment, suite, building (optional)"
        autoComplete="address-line2"
        error={errors.line2?.message}
        {...register('line2')}
      />
      <Input
        label="Area or neighbourhood (optional)"
        autoComplete="address-level3"
        error={errors.area?.message}
        {...register('area')}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="City or district"
          autoComplete="address-level2"
          error={errors.city?.message}
          {...register('city')}
        />
        <Input
          label="State, region or division"
          autoComplete="address-level1"
          error={errors.state?.message}
          {...register('state')}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Postal code (if any)"
          autoComplete="postal-code"
          error={errors.postalCode?.message}
          {...register('postalCode')}
        />
        <div className="space-y-1">
          <label htmlFor={countryId} className="block text-sm font-medium text-stone-700">
            Country
          </label>
          <select
            id={countryId}
            autoComplete="country"
            aria-invalid={errors.country ? true : undefined}
            aria-describedby={errors.country ? `${countryId}-message` : undefined}
            className="block h-11 w-full border border-stone-300 bg-white px-3 text-sm focus:border-stone-900 focus:ring-1 focus:ring-stone-900 focus:outline-none"
            {...register('country')}
          >
            <option value="">Select a country</option>
            {countryOptions().map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
          {errors.country && (
            <p id={`${countryId}-message`} className="text-sm text-red-700">
              {errors.country.message}
            </p>
          )}
        </div>
      </div>
    </>
  );
}
