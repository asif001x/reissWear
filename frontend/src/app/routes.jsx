import PageLoader from '../components/common/PageLoader.jsx';
import RouteError from '../components/common/RouteError.jsx';
import NotFoundPage from '../components/common/NotFoundPage.jsx';
import HomePage from '../features/home/pages/HomePage.jsx';
import StoreLayout from '../layouts/StoreLayout.jsx';

const lazyPage = (load) => async () => ({ Component: (await load()).default });

/**
 * Route tree (docs/ARCHITECTURE.md §6.3). The storefront home is eager; everything else is
 * code-split. Admin routes have their own layout and never render inside StoreLayout.
 */
export const routes = [
  {
    path: '/',
    Component: StoreLayout,
    errorElement: <RouteError />,
    // Shown while a lazy child (e.g. /products) loads on a direct first visit.
    HydrateFallback: PageLoader,
    children: [
      { index: true, Component: HomePage },
      {
        path: 'products',
        lazy: lazyPage(() => import('../features/catalog/pages/ProductsPage.jsx')),
      },
      {
        path: 'c/:categorySlug',
        lazy: lazyPage(() => import('../features/catalog/pages/ProductsPage.jsx')),
      },
      {
        path: 'brands/:brandSlug',
        lazy: lazyPage(() => import('../features/catalog/pages/ProductsPage.jsx')),
      },
      {
        path: 'products/:slug',
        lazy: lazyPage(() => import('../features/catalog/pages/ProductDetailsPage.jsx')),
      },
      {
        path: 'search',
        lazy: lazyPage(() => import('../features/catalog/pages/SearchPage.jsx')),
      },
      // Cart, checkout (Phases 5–6). Checkout decides between customer and guest checkout.
      { path: 'cart', lazy: lazyPage(() => import('../features/cart/pages/CartPage.jsx')) },
      {
        path: 'checkout',
        lazy: lazyPage(() => import('../features/checkout/pages/CheckoutPage.jsx')),
      },
      {
        path: 'checkout/complete/:orderNumber',
        lazy: lazyPage(() => import('../features/checkout/pages/OrderConfirmationPage.jsx')),
      },
      // Guest orders (no account): find one by number + phone, or open it with its key.
      {
        path: 'orders/track',
        lazy: lazyPage(() => import('../features/guestOrders/pages/TrackOrderPage.jsx')),
      },
      {
        path: 'orders/track/:orderNumber',
        lazy: lazyPage(() => import('../features/guestOrders/pages/GuestOrderPage.jsx')),
      },
      // Customer authentication (Phase 1).
      { path: 'login', lazy: lazyPage(() => import('../features/auth/pages/LoginPage.jsx')) },
      {
        path: 'register',
        lazy: lazyPage(() => import('../features/auth/pages/RegisterPage.jsx')),
      },
      {
        path: 'verify-email',
        lazy: lazyPage(() => import('../features/auth/pages/VerifyEmailPage.jsx')),
      },
      {
        path: 'forgot-password',
        lazy: lazyPage(() => import('../features/auth/pages/ForgotPasswordPage.jsx')),
      },
      {
        path: 'reset-password',
        lazy: lazyPage(() => import('../features/auth/pages/ResetPasswordPage.jsx')),
      },
      // Customer account: guarded by AccountShell (signed-in customers only).
      {
        path: 'account',
        lazy: lazyPage(() => import('../features/account/AccountShell.jsx')),
        children: [
          {
            index: true,
            lazy: lazyPage(() => import('../features/account/pages/AccountOverviewPage.jsx')),
          },
          {
            path: 'profile',
            lazy: lazyPage(() => import('../features/account/pages/ProfilePage.jsx')),
          },
          {
            path: 'addresses',
            lazy: lazyPage(() => import('../features/account/pages/AddressesPage.jsx')),
          },
          {
            path: 'orders',
            lazy: lazyPage(() => import('../features/orders/pages/OrdersPage.jsx')),
          },
          {
            path: 'orders/:orderNumber',
            lazy: lazyPage(() => import('../features/orders/pages/OrderDetailPage.jsx')),
          },
        ],
      },
      { path: '*', Component: NotFoundPage },
    ],
  },
  // Public admin pages: no admin layout, no session required.
  {
    path: '/admin/login',
    errorElement: <RouteError />,
    HydrateFallback: PageLoader,
    lazy: lazyPage(() => import('../features/admin/pages/AdminLoginPage.jsx')),
  },
  {
    path: '/admin/accept-invite',
    errorElement: <RouteError />,
    HydrateFallback: PageLoader,
    lazy: lazyPage(() => import('../features/admin/pages/AcceptInvitePage.jsx')),
  },
  // Staff only (AdminShell). Each page also checks its permission; the API enforces it.
  {
    path: '/admin',
    errorElement: <RouteError />,
    HydrateFallback: PageLoader,
    lazy: lazyPage(() => import('../features/admin/AdminShell.jsx')),
    children: [
      { index: true, lazy: lazyPage(() => import('../features/admin/pages/DashboardPage.jsx')) },
      { path: 'staff', lazy: lazyPage(() => import('../features/admin/staff/StaffListPage.jsx')) },
      {
        path: 'staff/:staffId',
        lazy: lazyPage(() => import('../features/admin/staff/StaffDetailPage.jsx')),
      },
      { path: 'roles', lazy: lazyPage(() => import('../features/admin/roles/RolesListPage.jsx')) },
      {
        path: 'roles/new',
        lazy: lazyPage(() => import('../features/admin/roles/RoleCreatePage.jsx')),
      },
      {
        path: 'roles/:roleId',
        lazy: lazyPage(() => import('../features/admin/roles/RoleDetailPage.jsx')),
      },
      // Catalogue (Phase 3)
      {
        path: 'categories',
        lazy: lazyPage(() => import('../features/admin/catalogue/categories/CategoriesPage.jsx')),
      },
      {
        path: 'categories/new',
        lazy: lazyPage(
          () => import('../features/admin/catalogue/categories/CategoryCreatePage.jsx'),
        ),
      },
      {
        path: 'categories/:categoryId',
        lazy: lazyPage(
          () => import('../features/admin/catalogue/categories/CategoryDetailPage.jsx'),
        ),
      },
      {
        path: 'products',
        lazy: lazyPage(() => import('../features/admin/catalogue/products/ProductsPage.jsx')),
      },
      {
        path: 'products/new',
        lazy: lazyPage(() => import('../features/admin/catalogue/products/ProductCreatePage.jsx')),
      },
      {
        path: 'products/:productId',
        lazy: lazyPage(() => import('../features/admin/catalogue/products/ProductDetailPage.jsx')),
      },
      {
        path: 'inventory',
        lazy: lazyPage(() => import('../features/admin/catalogue/inventory/InventoryPage.jsx')),
      },
      {
        path: 'brands',
        lazy: lazyPage(() => import('../features/admin/catalogue/brands/BrandsPage.jsx')),
      },
      {
        path: 'brands/new',
        lazy: lazyPage(() => import('../features/admin/catalogue/brands/BrandCreatePage.jsx')),
      },
      {
        path: 'brands/:brandId',
        lazy: lazyPage(() => import('../features/admin/catalogue/brands/BrandDetailPage.jsx')),
      },
      // Orders & shipping (Phases 6–7)
      {
        path: 'orders',
        lazy: lazyPage(() => import('../features/admin/orders/OrdersPage.jsx')),
      },
      {
        path: 'orders/:orderId',
        lazy: lazyPage(() => import('../features/admin/orders/OrderDetailPage.jsx')),
      },
      {
        path: 'shipping',
        lazy: lazyPage(() => import('../features/admin/orders/ShippingMethodsPage.jsx')),
      },
      // Manual payments (Phase 8)
      {
        path: 'payments',
        lazy: lazyPage(() => import('../features/admin/payments/PaymentsPage.jsx')),
      },
      {
        path: 'payments/:paymentId',
        lazy: lazyPage(() => import('../features/admin/payments/PaymentDetailPage.jsx')),
      },
      {
        path: 'payment-methods',
        lazy: lazyPage(() => import('../features/admin/payments/PaymentMethodsPage.jsx')),
      },
      {
        path: 'audit-logs',
        lazy: lazyPage(() => import('../features/admin/audit/AuditLogPage.jsx')),
      },
      {
        path: 'newsletter',
        lazy: lazyPage(() => import('../features/admin/newsletter/NewsletterSubscribersPage.jsx')),
      },
      {
        path: 'settings',
        lazy: lazyPage(() => import('../features/admin/settings/SettingsPage.jsx')),
      },
      {
        path: 'audit-logs/:auditLogId',
        lazy: lazyPage(() => import('../features/admin/audit/AuditLogDetailPage.jsx')),
      },
      {
        path: '*',
        lazy: lazyPage(() => import('../features/admin/pages/AdminNotFoundPage.jsx')),
      },
    ],
  },
];
