import { useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { ACCOUNT_TYPES } from '@shop/shared/constants/roles';
import { useSession } from '../auth/useSession.js';
import {
  useAddCartItemMutation,
  useClearCartMutation,
  useGetCartQuery,
  usePriceGuestCartQuery,
  useRemoveCartItemMutation,
  useRevalidateCartMutation,
  useUpdateCartItemMutation,
} from './cartApi.js';
import {
  MAX_LINES,
  MAX_LINE_QUANTITY,
  itemAdded,
  itemRemoved,
  quantityChanged,
  selectCartCount,
  selectCartLines,
} from './cartSlice.js';

const ok = { ok: true, error: null };
const refused = (message) => ({ ok: false, error: { status: 409, message } });
const outcome = async (promise) => {
  const result = await promise;
  return result.error ? { ok: false, error: result.error } : ok;
};

/**
 * One cart interface for the whole storefront. Signed-in customers use their server cart;
 * everyone else (guests, staff browsing the shop) uses the browser bag, priced by the server.
 * Either way the figures shown (`cart`) come from the API.
 *
 * `priced`: whether guest lines should be priced now (the drawer or cart page is open). The
 * server cart is always loaded for customers, so the header count is the real cart.
 *
 * Every action resolves to `{ ok, error }` (error: the normalised API error).
 */
export function useCart({ priced = true } = {}) {
  const dispatch = useDispatch();
  const { status, user } = useSession();
  const isCustomer = status === 'authenticated' && user?.accountType === ACCOUNT_TYPES.CUSTOMER;
  const guestLines = useSelector(selectCartLines);
  const guestCount = useSelector(selectCartCount);

  const server = useGetCartQuery(undefined, { skip: !isCustomer });
  const guest = usePriceGuestCartQuery(guestLines, {
    skip: isCustomer || !priced || guestLines.length === 0,
  });
  const [addItem, addState] = useAddCartItemMutation();
  const [updateItem, updateState] = useUpdateCartItemMutation();
  const [removeItem, removeState] = useRemoveCartItemMutation();
  const [clearItems, clearState] = useClearCartMutation();
  const [revalidateItems, revalidateState] = useRevalidateCartMutation();

  const add = useCallback(
    async ({ slug, sku, maxQuantity }, quantity = 1) => {
      if (!isCustomer) {
        // The same limits the server cart enforces, so a guest is told instead of the bag
        // silently holding less than asked for.
        const line = guestLines.find((l) => l.slug === slug && l.sku === sku);
        const inBag = line?.quantity ?? 0;
        const max = Math.min(maxQuantity ?? MAX_LINE_QUANTITY, MAX_LINE_QUANTITY);
        if (inBag + quantity > max) {
          const left = Math.max(0, max - inBag);
          return refused(
            left === 0
              ? `Your bag already holds the most you can buy of this item (${inBag}).`
              : `Only ${left} more can be added (already in your bag: ${inBag}).`,
          );
        }
        if (!line && guestLines.length >= MAX_LINES) {
          return refused(`Your bag can hold at most ${MAX_LINES} different items.`);
        }
        dispatch(itemAdded({ slug, sku, quantity, maxQuantity }));
        return ok;
      }
      return outcome(addItem({ slug, sku, quantity }));
    },
    [addItem, dispatch, guestLines, isCustomer],
  );

  const setQuantity = useCallback(
    (item, quantity) => {
      if (isCustomer) return outcome(updateItem({ id: item.id, quantity }));
      dispatch(
        quantityChanged({
          slug: item.slug,
          sku: item.sku,
          quantity,
          maxQuantity: item.maxQuantity,
        }),
      );
      return Promise.resolve(ok);
    },
    [dispatch, isCustomer, updateItem],
  );

  const remove = useCallback(
    (item) => {
      if (isCustomer) return outcome(removeItem(item.id));
      dispatch(itemRemoved({ slug: item.slug, sku: item.sku }));
      return Promise.resolve(ok);
    },
    [dispatch, isCustomer, removeItem],
  );

  const clear = useCallback(() => {
    if (isCustomer) return outcome(clearItems());
    for (const line of guestLines) dispatch(itemRemoved(line));
    return Promise.resolve(ok);
  }, [clearItems, dispatch, guestLines, isCustomer]);

  const revalidate = useCallback(
    () => (isCustomer ? outcome(revalidateItems()) : Promise.resolve(ok)),
    [isCustomer, revalidateItems],
  );

  const source = isCustomer ? server : guest;
  const emptyGuest = !isCustomer && guestLines.length === 0;
  return {
    mode: isCustomer ? 'server' : 'guest',
    isCustomer,
    sessionKnown: status !== 'unknown',
    cart: emptyGuest ? null : source.currentData,
    count: isCustomer ? (server.currentData?.itemCount ?? 0) : guestCount,
    lineCount: isCustomer ? (server.currentData?.lineCount ?? 0) : guestLines.length,
    isEmpty: isCustomer ? server.currentData?.lineCount === 0 : guestLines.length === 0,
    isLoading: !emptyGuest && !source.currentData && (source.isFetching || source.isLoading),
    isFetching: source.isFetching,
    error: emptyGuest ? null : source.error,
    refetch: source.refetch,
    busy:
      addState.isLoading ||
      updateState.isLoading ||
      removeState.isLoading ||
      clearState.isLoading ||
      revalidateState.isLoading,
    add,
    setQuantity,
    remove,
    clear,
    revalidate,
  };
}
