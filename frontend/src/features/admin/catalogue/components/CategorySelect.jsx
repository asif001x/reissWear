import Select from '../../../../components/ui/Select.jsx';
import { useGetCategoryTreeQuery } from '../../api/catalogueApi.js';
import { flattenCategoryTree } from '../catalogueLabels.js';

const INDENT = '   ';

/**
 * Category picker over the whole tree (indented by level). register()-compatible; the value is a
 * category id or '' for "none".
 * - `excludeId`: hides that category and its subtree (choosing a new parent for it).
 * - `maxLevel`: categories deeper than this are listed but cannot be chosen.
 */
export default function CategorySelect({
  label = 'Category',
  noneLabel = 'No category',
  excludeId,
  maxLevel,
  error,
  hint,
  ref,
  ...props
}) {
  const { data, isLoading, error: loadError } = useGetCategoryTreeQuery();
  const options = flattenCategoryTree(data?.tree ?? []).filter(
    (node) =>
      !excludeId || (node.id !== excludeId && !node.ancestors.some((a) => a.id === excludeId)),
  );
  return (
    <Select
      label={label}
      ref={ref}
      error={error}
      hint={loadError ? 'Categories could not be loaded.' : hint}
      disabled={isLoading || Boolean(loadError) || props.disabled}
      {...props}
    >
      <option value="">{isLoading ? 'Loading categories…' : noneLabel}</option>
      {options.map((node) => (
        <option
          key={node.id}
          value={node.id}
          disabled={maxLevel !== undefined && node.level > maxLevel}
        >
          {INDENT.repeat(node.level)}
          {node.name}
          {node.status === 'inactive' ? ' (inactive)' : ''}
        </option>
      ))}
    </Select>
  );
}
