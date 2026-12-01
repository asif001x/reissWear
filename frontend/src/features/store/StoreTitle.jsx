import { useStoreIdentity } from './storeIdentity.js';

/** Document title "<title> | <store name>" (the store name from /admin/settings). */
export default function StoreTitle({ title }) {
  const { name } = useStoreIdentity();
  return <title>{title ? `${title} | ${name}` : name}</title>;
}
