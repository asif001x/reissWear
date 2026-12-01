import { Link } from 'react-router';
import { useStoreIdentity } from '../../features/store/storeIdentity.js';
import { cn } from '../../lib/cn.js';
import ShopImage from '../../components/ui/ShopImage.jsx';

/** The store logo (from /admin/settings), or the store name as a text logo. */
export default function Wordmark({ className, onClick }) {
  const { name, logo } = useStoreIdentity();
  return (
    <Link
      to="/"
      onClick={onClick}
      aria-label={logo ? `${name}, home` : undefined}
      className={cn(
        'font-display text-xl tracking-[0.32em] text-stone-900 uppercase sm:text-2xl',
        logo && 'tracking-normal normal-case',
        className,
      )}
    >
      {logo ? (
        <ShopImage
          src={logo.url}
          sizes="180px"
          maxWidth={384}
          alt={name}
          width={logo.width ?? undefined}
          height={logo.height ?? undefined}
          className="h-9 w-auto max-w-[180px] object-contain sm:h-10"
        />
      ) : (
        name
      )}
    </Link>
  );
}
