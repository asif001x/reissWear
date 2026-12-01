import { Link } from 'react-router';
import Icon from '../../../../components/ui/Icon.jsx';
import { CatalogueStatusBadge } from '../components/CatalogueBadges.jsx';

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function MoveButton({ label, icon, disabled, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:pointer-events-none disabled:opacity-30"
    >
      <Icon name={icon} label={label} className="size-4" />
    </button>
  );
}

function Branch({ nodes, canReorder, busy, onMove }) {
  return (
    <ul className="divide-y divide-slate-100">
      {nodes.map((node, index) => (
        <li key={node.id}>
          <div
            className="flex items-center gap-3 py-2.5 pr-4"
            style={{ paddingLeft: `${1 + node.level * 1.5}rem` }}
          >
            {node.level > 0 && (
              <span aria-hidden="true" className="text-slate-300">
                └
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  to={`/admin/categories/${node.id}`}
                  className="font-medium text-slate-900 hover:text-brand-700 hover:underline"
                >
                  {node.name}
                </Link>
                {node.status !== 'active' && <CatalogueStatusBadge status={node.status} />}
              </div>
              <p className="text-xs text-slate-500">
                {count(node.productCount, 'product', 'products')}
                {node.childCount > 0 &&
                  ` · ${count(node.childCount, 'subcategory', 'subcategories')}`}
              </p>
            </div>
            {canReorder && nodes.length > 1 && (
              <div className="flex shrink-0">
                <MoveButton
                  icon="arrowUp"
                  label={`Move ${node.name} up`}
                  disabled={busy || index === 0}
                  onClick={() => onMove(nodes, index, -1)}
                />
                <MoveButton
                  icon="arrowDown"
                  label={`Move ${node.name} down`}
                  disabled={busy || index === nodes.length - 1}
                  onClick={() => onMove(nodes, index, 1)}
                />
              </div>
            )}
          </div>
          {node.children?.length > 0 && (
            <Branch nodes={node.children} canReorder={canReorder} busy={busy} onMove={onMove} />
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * The category hierarchy as nested lists. Siblings can be moved up or down; `onReorder(parentId,
 * categoryIds)` receives the full new order of that parent's children.
 */
export default function CategoryTree({ tree, canReorder, busy, onReorder }) {
  const move = (siblings, index, delta) => {
    const ids = siblings.map((n) => n.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + delta, 0, moved);
    onReorder(siblings[index].parent?.id ?? null, ids);
  };
  return (
    <nav aria-label="Category hierarchy">
      <Branch nodes={tree} canReorder={canReorder} busy={busy} onMove={move} />
    </nav>
  );
}
