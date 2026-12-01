import { useState } from 'react';
import { Outlet, ScrollRestoration } from 'react-router';
import Drawer from '../components/ui/Drawer.jsx';
import AdminHeader from '../features/admin/components/AdminHeader.jsx';
import AdminSidebar, { AdminNavLinks } from '../features/admin/components/AdminSidebar.jsx';
import { NoticesProvider } from '../features/admin/NoticesProvider.jsx';

// A layout preference, not session data: safe in localStorage (tokens never are).
const COLLAPSE_KEY = 'admin.sidebarCollapsed';
const readCollapsed = () => {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
};

/** Admin shell: separate from the storefront layout and loaded lazily with the admin routes. */
export default function AdminLayout() {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [navigationOpen, setNavigationOpen] = useState(false);

  const toggle = () =>
    setCollapsed((value) => {
      try {
        window.localStorage.setItem(COLLAPSE_KEY, value ? '0' : '1');
      } catch {
        // storage unavailable: the preference just isn't remembered
      }
      return !value;
    });

  return (
    <NoticesProvider>
      <div className="min-h-screen bg-[#f1f4f9] text-slate-900 lg:flex">
        <a
          href="#admin-main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:shadow"
        >
          Skip to content
        </a>
        <ScrollRestoration />
        <AdminSidebar collapsed={collapsed} onToggle={toggle} />
        <Drawer
          open={navigationOpen}
          onClose={() => setNavigationOpen(false)}
          title="Navigation"
          side="left"
        >
          <div className="-mx-2 rounded-lg bg-slate-900 p-2">
            <AdminNavLinks onNavigate={() => setNavigationOpen(false)} />
          </div>
        </Drawer>
        <div className="flex min-w-0 flex-1 flex-col">
          <AdminHeader onOpenNavigation={() => setNavigationOpen(true)} />
          <main id="admin-main" tabIndex={-1} className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-7xl">
              <Outlet />
            </div>
          </main>
        </div>
      </div>
    </NoticesProvider>
  );
}
