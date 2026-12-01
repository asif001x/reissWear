import Icon from '../../../components/ui/Icon.jsx';
import { config } from '../../../lib/config.js';
import ProfileMenu from './ProfileMenu.jsx';

/** Top bar: navigation button (below `lg`), store name on small screens, profile menu. */
export default function AdminHeader({ onOpenNavigation }) {
  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onOpenNavigation}
          className="-ml-2 rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
        >
          <Icon name="menu" label="Open navigation" />
        </button>
        <span className="text-sm font-semibold text-slate-900 lg:hidden">
          {config.appName} Admin
        </span>
      </div>
      <ProfileMenu />
    </header>
  );
}
