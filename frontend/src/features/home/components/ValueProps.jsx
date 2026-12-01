import Icon from '../../../components/ui/Icon.jsx';
import { cn } from '../../../lib/cn.js';

// Columns on wide screens follow the number of items (1–4), so a short list is not squeezed
// into the left side of the row.
const LG_COLUMNS = { 1: 'lg:grid-cols-1', 2: 'lg:grid-cols-2', 3: 'lg:grid-cols-3' };

/** "Why shop with us" strip. `items` is the admin's `homeValueProps.items` (plain text). */
export default function ValueProps({ items }) {
  return (
    <section aria-label="Why shop with us" className="border-y border-stone-200 bg-canvas">
      <ul
        className={cn(
          'mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 lg:px-8',
          items.length > 1 && 'sm:grid-cols-2',
          LG_COLUMNS[items.length] ?? 'lg:grid-cols-4',
        )}
      >
        {items.map((item, index) => (
          <li key={`${index}-${item.title}`} className="space-y-3">
            <Icon name={item.icon} className="size-6 text-brand-600" />
            <h3 className="text-sm font-semibold text-stone-900">{item.title}</h3>
            {item.body && (
              <p className="text-sm leading-relaxed whitespace-pre-line text-stone-600">
                {item.body}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
