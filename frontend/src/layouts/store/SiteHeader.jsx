import { useState } from 'react';
import { useDispatch } from 'react-redux';
import { Link, useLocation } from 'react-router';
import Icon from '../../components/ui/Icon.jsx';
import { cartOpened } from '../../features/cart/cartSlice.js';
import { useCart } from '../../features/cart/useCart.js';
import { useSession } from '../../features/auth/useSession.js';
import { useGetCategoriesQuery } from '../../features/catalog/catalogApi.js';
import SearchForm from '../../features/catalog/components/SearchForm.jsx';
import { cn } from '../../lib/cn.js';
import { accountLink } from './accountLink.js';
import MobileMenu from './MobileMenu.jsx';
import { headerLinks } from './navigation.js';
import Wordmark from './Wordmark.jsx';

const iconButton =
  'relative inline-flex size-10 items-center justify-center text-stone-700 transition-colors hover:text-stone-900';

export default function SiteHeader() {
  const dispatch = useDispatch();
  const { pathname, search } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const { data } = useGetCategoriesQuery();
  const categories = data?.tree ?? [];
  // The real cart: the server cart for customers, the browser bag for guests.
  const { count } = useCart({ priced: false });
  const { isAuthenticated, user } = useSession();
  // Staff accounts have no customer account area: their icon opens the admin.
  const account = accountLink(isAuthenticated, user);

  // A link is current only when both path and query match (e.g. "New in" vs "Shop all").
  const isCurrent = (to) => `${pathname}${search}` === to;

  return (
    <header className="sticky top-0 z-40 border-b border-stone-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-4 sm:px-6 lg:h-20 lg:gap-8 lg:px-8">
        <button
          type="button"
          className={cn(iconButton, '-ml-2 lg:hidden')}
          onClick={() => setMenuOpen(true)}
          aria-haspopup="dialog"
        >
          <Icon name="menu" label="Open menu" />
        </button>

        <Wordmark className="max-lg:absolute max-lg:left-1/2 max-lg:-translate-x-1/2" />

        <nav aria-label="Main" className="hidden lg:block">
          <ul className="flex items-center gap-6">
            {headerLinks(categories).map((link) => (
              <li key={link.to}>
                <Link
                  to={link.to}
                  aria-current={isCurrent(link.to) ? 'page' : undefined}
                  className={cn(
                    'relative py-2 text-base transition-colors hover:text-stone-900',
                    'after:absolute after:inset-x-0 after:-bottom-0.5 after:h-px after:origin-left after:scale-x-0 after:bg-stone-900 after:transition-transform hover:after:scale-x-100',
                    isCurrent(link.to) ? 'text-stone-900 after:scale-x-100' : 'text-stone-600',
                  )}
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="ml-auto flex items-center gap-1">
          <SearchForm className="mr-2 hidden w-60 xl:block" defaultValue="" />
          <button
            type="button"
            className={cn(iconButton, 'xl:hidden')}
            onClick={() => setSearchOpen((open) => !open)}
            aria-expanded={searchOpen}
            aria-controls="header-search"
          >
            <Icon
              name={searchOpen ? 'close' : 'search'}
              label={searchOpen ? 'Close search' : 'Search'}
            />
          </button>
          <Link to={account.to} className={cn(iconButton, 'max-sm:hidden')}>
            <Icon name="user" label={account.label} />
          </Link>
          <button
            type="button"
            className={cn(iconButton, '-mr-2')}
            onClick={() => dispatch(cartOpened())}
            aria-haspopup="dialog"
            aria-label={`Bag, ${count} ${count === 1 ? 'item' : 'items'}`}
          >
            <Icon name="bag" />
            {count > 0 && (
              <span
                aria-hidden="true"
                className="absolute top-1 right-0.5 flex size-4.5 items-center justify-center rounded-full bg-stone-900 text-[10px] font-semibold text-white"
              >
                {count > 99 ? '99+' : count}
              </span>
            )}
          </button>
        </div>
      </div>

      {searchOpen && (
        <div
          id="header-search"
          className="border-t border-stone-200 bg-white px-4 py-3 sm:px-6 xl:hidden"
        >
          <SearchForm
            autoFocus
            onSubmitted={() => setSearchOpen(false)}
            className="mx-auto max-w-2xl"
          />
        </div>
      )}

      <MobileMenu open={menuOpen} onClose={() => setMenuOpen(false)} categories={categories} />
    </header>
  );
}
