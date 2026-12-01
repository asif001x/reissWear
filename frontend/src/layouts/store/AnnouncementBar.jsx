import { useStoreIdentity } from '../../features/store/storeIdentity.js';

/** Header announcement from /admin/settings; hidden when the admin leaves it empty. */
export default function AnnouncementBar() {
  const { announcement } = useStoreIdentity();
  if (!announcement) return null;
  return (
    <div className="bg-stone-900 px-4 py-2 text-center text-xs tracking-wide text-stone-100">
      {announcement}
    </div>
  );
}
