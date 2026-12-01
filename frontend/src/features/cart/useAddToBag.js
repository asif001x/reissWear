import { useCallback } from 'react';
import { useDispatch } from 'react-redux';
import { cartOpened } from './cartSlice.js';
import { useCart } from './useCart.js';

/**
 * Adds a variant to the cart (the server cart for customers, the browser bag otherwise) and
 * opens the drawer. `item`: { slug, sku, maxQuantity } as the API returned them. Resolves to
 * `{ ok, error }`: the server may refuse (stock, limits) and the caller shows why.
 */
export function useAddToBag() {
  const dispatch = useDispatch();
  const { add } = useCart({ priced: false });
  return useCallback(
    async (item, quantity = 1) => {
      const result = await add(item, quantity);
      if (result.ok) dispatch(cartOpened());
      return result;
    },
    [add, dispatch],
  );
}
