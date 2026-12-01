import { PAGINATION } from '@shop/shared/constants/pagination';
import Select from '../../../../components/ui/Select.jsx';
import { useListBrandsQuery } from '../../api/catalogueApi.js';

/** Brand picker (first 100 brands by name). register()-compatible; '' = no brand. */
export default function BrandSelect({
  label = 'Brand',
  noneLabel = 'No brand',
  error,
  hint,
  ref,
  ...props
}) {
  const {
    data,
    isLoading,
    error: loadError,
  } = useListBrandsQuery({
    limit: PAGINATION.MAX_LIMIT,
    sort: 'name',
  });
  return (
    <Select
      label={label}
      ref={ref}
      error={error}
      hint={loadError ? 'Brands could not be loaded.' : hint}
      disabled={isLoading || Boolean(loadError) || props.disabled}
      {...props}
    >
      <option value="">{isLoading ? 'Loading brands…' : noneLabel}</option>
      {(data?.items ?? []).map((brand) => (
        <option key={brand.id} value={brand.id}>
          {brand.name}
          {brand.status === 'inactive' ? ' (inactive)' : ''}
        </option>
      ))}
    </Select>
  );
}
