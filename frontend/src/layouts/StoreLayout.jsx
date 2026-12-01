import { Outlet, ScrollRestoration } from 'react-router';
import CartSync from '../features/cart/CartSync.jsx';
import CartDrawer from '../features/cart/components/CartDrawer.jsx';
import AnnouncementBar from './store/AnnouncementBar.jsx';
import SiteFooter from './store/SiteFooter.jsx';
import SiteHeader from './store/SiteHeader.jsx';

/**
 * Customer storefront shell. Admin pages never render inside this layout. Pages own their
 * width (Container) so the home page can use full-bleed sections.
 */
export default function StoreLayout() {
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only z-50 bg-white px-4 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <AnnouncementBar />
      <SiteHeader />
      <main id="main" className="flex-1">
        <Outlet />
      </main>
      <SiteFooter />
      <CartDrawer />
      <CartSync />
      {/* A new page opens at the top (Back restores where you were). */}
      <ScrollRestoration />
    </div>
  );
}
