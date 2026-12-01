import Icon from '../../../components/ui/Icon.jsx';
import { cn } from '../../../lib/cn.js';

const go = (id, setActive) => {
  setActive(id);
  const element = document.getElementById(id);
  element?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  element?.focus?.({ preventScroll: true });
};

function StateDot({ on }) {
  if (on === undefined) return null;
  return (
    <span
      className={cn(
        'ml-auto shrink-0 text-[11px] font-medium',
        on ? 'text-green-700' : 'text-slate-400',
      )}
    >
      {on ? 'On' : 'Off'}
    </span>
  );
}

/**
 * The settings page's own menu: every card grouped (Store, Home page, …) with its on/off state.
 * Large screens: a sticky list beside the cards. Small screens: a sticky row of chips. Every
 * card stays on the page (unsaved edits are kept); the menu scrolls to one and highlights the
 * card in view.
 */
export default function SettingsNav({ groups, active, setActive }) {
  const items = groups.flatMap((g) => g.items);
  return (
    <>
      {/* Small screens: chips that scroll sideways. */}
      <nav
        aria-label="Settings sections"
        className="sticky top-16 z-20 -mx-4 mb-4 border-b border-slate-200 bg-[#f1f4f9]/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6 lg:hidden"
      >
        <ul className="flex gap-2 overflow-x-auto pb-0.5">
          {items.map((item) => (
            <li key={item.id} className="shrink-0">
              <button
                type="button"
                onClick={() => go(item.id, setActive)}
                aria-current={active === item.id ? 'true' : undefined}
                className={cn(
                  'flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors',
                  active === item.id
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400',
                )}
              >
                <Icon name={item.icon} className="size-3.5" />
                {item.short}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      {/* Large screens: a sticky list beside the cards. */}
      <nav aria-label="Settings menu" className="hidden lg:block">
        <div className="sticky top-22 space-y-5">
          {groups.map((group) => (
            <div key={group.label} className="space-y-1">
              <p className="px-3 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                {group.label}
              </p>
              <ul className="space-y-0.5">
                {group.items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => go(item.id, setActive)}
                      aria-current={active === item.id ? 'true' : undefined}
                      className={cn(
                        'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors',
                        active === item.id
                          ? 'bg-white font-medium text-slate-900 shadow-sm ring-1 ring-slate-200'
                          : 'text-slate-600 hover:bg-white/70 hover:text-slate-900',
                      )}
                    >
                      <Icon
                        name={item.icon}
                        className={cn(
                          'size-4 shrink-0',
                          active === item.id ? 'text-brand-600' : 'text-slate-400',
                        )}
                      />
                      <span className="truncate">{item.short}</span>
                      <StateDot on={item.on} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </nav>
    </>
  );
}
