import { NavLink } from 'react-router';
import Icon from '../../../components/ui/Icon.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { cn } from '../../../lib/cn.js';
import { config } from '../../../lib/config.js';
import { ADMIN_NAVIGATION } from '../navigation.js';

/** Navigation filtered by permission (UI only). Used in the desktop sidebar and mobile drawer. */
export function AdminNavLinks({ collapsed = false, onNavigate }) {
  const { can } = usePermissions();
  return (
    <nav aria-label="Admin" className="flex flex-col gap-1">
      {ADMIN_NAVIGATION.filter((item) => can(item.permission)).map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          onClick={onNavigate}
          title={collapsed ? item.label : undefined}
          className={({ isActive }) =>
            cn(
              'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium',
              collapsed && 'justify-center px-2',
              isActive
                ? 'bg-slate-800 text-white'
                : 'text-slate-300 hover:bg-slate-800/70 hover:text-white',
            )
          }
        >
          <Icon name={item.icon} />
          <span className={cn(collapsed && 'sr-only')}>{item.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

/** Desktop sidebar (hidden below `lg`, where the header opens the navigation drawer). */
export default function AdminSidebar({ collapsed, onToggle }) {
  return (
    <aside
      className={cn(
        'sticky top-0 hidden h-screen shrink-0 flex-col border-r border-slate-800 bg-slate-900 text-slate-100 lg:flex',
        collapsed ? 'w-16' : 'w-64',
      )}
    >
      <div className={cn('flex h-16 items-center gap-2 px-4', collapsed && 'justify-center px-2')}>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-brand-600 text-sm font-bold">
          {config.appName.slice(0, 1)}
        </span>
        {!collapsed && (
          <span className="truncate text-sm font-semibold">{config.appName} Admin</span>
        )}
      </div>
      <div className="flex-1 overflow-y-auto px-2 py-2">
        <AdminNavLinks collapsed={collapsed} />
      </div>
      <div className="border-t border-slate-800 p-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          className={cn(
            'flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm text-slate-400 hover:bg-slate-800 hover:text-white',
            collapsed && 'justify-center px-2',
          )}
        >
          <Icon name="sidebar" />
          <span className={cn(collapsed && 'sr-only')}>
            {collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          </span>
        </button>
      </div>
    </aside>
  );
}
