import { Link } from 'react-router';
import Drawer from '../../components/ui/Drawer.jsx';
import Icon from '../../components/ui/Icon.jsx';
import { useSession } from '../../features/auth/useSession.js';
import SearchForm from '../../features/catalog/components/SearchForm.jsx';
import { accountLink } from './accountLink.js';
import { allCategoryLinks, NEW_ARRIVALS_LINK, SHOP_ALL_LINK } from './navigation.js';

const rowClass =
  'flex items-center justify-between py-3 text-base text-stone-900 hover:text-brand-700';

export default function MobileMenu({ open, onClose, categories }) {
  const { isAuthenticated, user } = useSession();
  const account = accountLink(isAuthenticated, user, { long: true });
  const links = [NEW_ARRIVALS_LINK, SHOP_ALL_LINK, ...allCategoryLinks(categories)];
  return (
    <Drawer open={open} onClose={onClose} title="Menu" side="left">
      <div className="space-y-6">
        <SearchForm onSubmitted={onClose} />
        <nav aria-label="Mobile">
          <ul className="divide-y divide-stone-100">
            {links.map((link) => (
              <li key={link.to}>
                <Link to={link.to} onClick={onClose} className={rowClass}>
                  {link.label}
                  <Icon name="chevronRight" className="size-4 text-stone-400" />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <Link
          to={account.to}
          onClick={onClose}
          className="flex items-center gap-3 border-t border-stone-200 pt-6 text-sm text-stone-700"
        >
          <Icon name="user" />
          {account.label}
        </Link>
      </div>
    </Drawer>
  );
}
