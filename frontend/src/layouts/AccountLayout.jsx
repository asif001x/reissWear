import { NavLink, Outlet, useNavigate } from 'react-router';
import Container from '../components/ui/Container.jsx';
import { useLogoutMutation } from '../features/auth/authApi.js';
import { useSession } from '../features/auth/useSession.js';
import { cn } from '../lib/cn.js';

const LINKS = [
  { to: '/account', label: 'Overview', end: true },
  { to: '/account/orders', label: 'Orders' },
  { to: '/account/profile', label: 'Profile & security' },
  { to: '/account/addresses', label: 'Addresses' },
];

/** Customer account area (inside the store layout, behind the customer guard). */
export default function AccountLayout() {
  const { user } = useSession();
  const navigate = useNavigate();
  const [logout, { isLoading }] = useLogoutMutation();

  // Leave the protected area first; otherwise the guard would bounce to /login the moment
  // the session ends. Logout always ends the local session, even if the request fails.
  const signOut = async () => {
    navigate('/', { replace: true });
    await logout();
  };

  return (
    <Container className="py-10 lg:py-14">
      <div className="mb-10 border-b border-stone-200 pb-8">
        <p className="text-xs font-semibold tracking-[0.2em] text-brand-600 uppercase">
          Your account
        </p>
        <p className="mt-2 font-display text-3xl text-stone-900 sm:text-4xl">Hello, {user?.name}</p>
      </div>
      <div className="grid gap-10 lg:grid-cols-[13rem_1fr] lg:gap-14">
        <nav aria-label="Account">
          <ul className="flex gap-6 overflow-x-auto text-sm lg:flex-col lg:gap-3">
            {LINKS.map((link) => (
              <li key={link.to} className="shrink-0">
                <NavLink
                  to={link.to}
                  end={link.end}
                  className={({ isActive }) =>
                    cn(
                      'hover:text-stone-900',
                      isActive
                        ? 'font-medium text-stone-900 underline underline-offset-4'
                        : 'text-stone-600',
                    )
                  }
                >
                  {link.label}
                </NavLink>
              </li>
            ))}
            <li className="shrink-0 lg:mt-4 lg:border-t lg:border-stone-200 lg:pt-4">
              <button
                type="button"
                onClick={signOut}
                disabled={isLoading}
                className="text-stone-600 hover:text-stone-900 disabled:opacity-50"
              >
                {isLoading ? 'Signing out…' : 'Sign out'}
              </button>
            </li>
          </ul>
        </nav>
        <div className="min-w-0">
          <Outlet />
        </div>
      </div>
    </Container>
  );
}
