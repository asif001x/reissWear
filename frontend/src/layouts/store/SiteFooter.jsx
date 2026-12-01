import { Link } from 'react-router';
import { ACCOUNT_TYPES } from '@shop/shared/constants/roles';
import { useSession } from '../../features/auth/useSession.js';
import { useGetCategoriesQuery } from '../../features/catalog/catalogApi.js';
import { useStoreIdentity } from '../../features/store/storeIdentity.js';
import { allCategoryLinks, NEW_ARRIVALS_LINK, SHOP_ALL_LINK } from './navigation.js';
import Wordmark from './Wordmark.jsx';

const heading = 'mb-4 text-sm font-semibold tracking-[0.18em] text-stone-900 uppercase';
const linkClass = 'text-stone-600 hover:text-stone-900 hover:underline underline-offset-4';

export default function SiteFooter() {
  const { data } = useGetCategoriesQuery();
  const categories = data?.tree ?? [];
  const store = useStoreIdentity();
  // Staff accounts have no customer account area: their link opens the admin.
  const { user } = useSession();
  const staff = user?.accountType === ACCOUNT_TYPES.STAFF;
  const telHref = `tel:${store.supportPhone.replace(/[^+0-9]/g, '')}`;

  return (
    <footer className="border-t border-stone-200 bg-canvas">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-16 sm:grid-cols-2 sm:px-6 lg:grid-cols-4 lg:px-8">
        <div className="space-y-4">
          <Wordmark />
          {store.footerText && (
            <p className="max-w-sm text-base leading-relaxed whitespace-pre-line text-stone-600">
              {store.footerText}
            </p>
          )}
          {(store.supportEmail || store.supportPhone || store.address) && (
            <address className="space-y-1 text-base text-stone-600 not-italic">
              {store.supportEmail && (
                <p>
                  <a href={`mailto:${store.supportEmail}`} className={linkClass}>
                    {store.supportEmail}
                  </a>
                </p>
              )}
              {store.supportPhone && (
                <p>
                  <a href={telHref} className={linkClass}>
                    {store.supportPhone}
                  </a>
                </p>
              )}
              {store.address && <p className="whitespace-pre-line">{store.address}</p>}
            </address>
          )}
        </div>

        <nav aria-label="Shop">
          <h2 className={heading}>Shop</h2>
          <ul className="space-y-3 text-base">
            {[NEW_ARRIVALS_LINK, SHOP_ALL_LINK, ...allCategoryLinks(categories)].map((link) => (
              <li key={link.to}>
                <Link to={link.to} className={linkClass}>
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        {store.shippingLines.length > 0 && (
          <div>
            <h2 className={heading}>{store.shippingTitle || 'Shipping & returns'}</h2>
            <div className="space-y-3 text-base text-stone-600">
              {store.shippingLines.map((line, index) => (
                <p key={index}>{line}</p>
              ))}
            </div>
          </div>
        )}

        <nav aria-label="Help">
          <h2 className={heading}>Help</h2>
          <ul className="space-y-3 text-base">
            <li>
              <Link to="/search" className={linkClass}>
                Search the shop
              </Link>
            </li>
            <li>
              <Link to="/orders/track" className={linkClass}>
                Track your order
              </Link>
            </li>
            <li>
              <Link to={staff ? '/admin' : '/account'} className={linkClass}>
                {staff ? 'Admin dashboard' : 'Your account'}
              </Link>
            </li>
          </ul>
        </nav>
      </div>

      <div className="border-t border-stone-200">
        <p className="mx-auto max-w-7xl px-4 py-6 text-center text-sm text-stone-500 sm:px-6 lg:px-8">
          {store.copyrightLine}
        </p>
      </div>
    </footer>
  );
}
