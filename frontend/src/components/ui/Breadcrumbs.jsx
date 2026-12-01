import { Link } from 'react-router';
import Icon from './Icon.jsx';

/** items: [{ label, to? }]. The last item is the current page. */
export default function Breadcrumbs({ items }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-1 text-sm text-stone-500">
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          return (
            // A trail position is unique even when labels repeat ("Home" root and a "Home"
            // category), so key by position plus target.
            <li key={`${index}:${item.to ?? item.label}`} className="flex items-center gap-1">
              {isLast || !item.to ? (
                <span aria-current={isLast ? 'page' : undefined} className="text-stone-800">
                  {item.label}
                </span>
              ) : (
                <Link to={item.to} className="hover:text-stone-900 hover:underline">
                  {item.label}
                </Link>
              )}
              {!isLast && <Icon name="chevronRight" className="size-3" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
