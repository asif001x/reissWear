import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { ACCOUNT_TYPES } from '@shop/shared/constants/roles';
import { useSession } from '../auth/useSession.js';
import { useMergeCartMutation } from './cartApi.js';
import { guestBagCleared, selectCartLines } from './cartSlice.js';

/**
 * When a customer is signed in and the browser still holds a guest bag, adds it to their
 * server cart once (POST /cart/merge: the server skips or caps what can no longer be bought),
 * then empties the guest bag. If the merge fails the bag is kept, so nothing is lost.
 * Renders nothing.
 */
export default function CartSync() {
  const dispatch = useDispatch();
  const { status, user } = useSession();
  const lines = useSelector(selectCartLines);
  const [merge, { isUninitialized }] = useMergeCartMutation();
  const isCustomer = status === 'authenticated' && user?.accountType === ACCOUNT_TYPES.CUSTOMER;
  const shouldMerge = isCustomer && lines.length > 0 && isUninitialized;

  useEffect(() => {
    if (!shouldMerge) return;
    merge(lines).then((result) => {
      if (!result.error) dispatch(guestBagCleared());
    });
  }, [dispatch, lines, merge, shouldMerge]);

  return null;
}
