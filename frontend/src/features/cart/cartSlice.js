import { createSlice } from '@reduxjs/toolkit';
import { CART_LIMITS } from '@shop/shared/constants/commerce';

export const MAX_LINE_QUANTITY = CART_LIMITS.MAX_LINE_QUANTITY;
/** Distinct variants the bag holds (the same limit as the server cart). */
export const MAX_LINES = CART_LIMITS.MAX_LINES;

/**
 * The guest bag (ARCHITECTURE.md §6.2 "cart-guest"). Holds only { slug, sku, quantity }: the
 * product (slug) and variant (SKU) chosen. Prices and availability always come from the API
 * (POST /cart/price), never from here. Kept in localStorage (bagStorage.js) so it survives a
 * reload, and merged into the server cart when a customer signs in (CartSync). Signed-in
 * customers use the server cart instead; `isOpen` (the drawer) is used by both.
 */
const initialState = { lines: [], isOpen: false };

const clamp = (quantity, max = MAX_LINE_QUANTITY) =>
  Math.max(1, Math.min(Math.floor(quantity), max, MAX_LINE_QUANTITY));
const same = (line, { slug, sku }) => line.slug === slug && line.sku === sku;

const cartSlice = createSlice({
  name: 'cart',
  initialState,
  reducers: {
    /** payload: { slug, sku, quantity = 1, maxQuantity } (maxQuantity from the API) */
    itemAdded(state, { payload }) {
      const { slug, sku, quantity = 1, maxQuantity = MAX_LINE_QUANTITY } = payload;
      if (!slug || !sku || maxQuantity < 1) return;
      const line = state.lines.find((l) => same(l, payload));
      if (line) line.quantity = clamp(line.quantity + quantity, maxQuantity);
      else if (state.lines.length < MAX_LINES) {
        state.lines.push({ slug, sku, quantity: clamp(quantity, maxQuantity) });
      }
      // Opening the drawer is the caller's choice (useAddToBag); the product page stays put.
    },
    /** payload: { slug, sku, quantity, maxQuantity } */
    quantityChanged(state, { payload }) {
      const line = state.lines.find((l) => same(l, payload));
      if (line) line.quantity = clamp(payload.quantity, payload.maxQuantity);
    },
    /** payload: { slug, sku } */
    itemRemoved(state, { payload }) {
      state.lines = state.lines.filter((l) => !same(l, payload));
    },
    /** After the bag was merged into the customer's server cart. */
    guestBagCleared(state) {
      state.lines = [];
    },
    cartOpened(state) {
      state.isOpen = true;
    },
    cartClosed(state) {
      state.isOpen = false;
    },
  },
  selectors: {
    selectCartLines: (state) => state.lines,
    selectCartCount: (state) => state.lines.reduce((sum, l) => sum + l.quantity, 0),
    selectCartOpen: (state) => state.isOpen,
  },
});

export const { itemAdded, quantityChanged, itemRemoved, guestBagCleared, cartOpened, cartClosed } =
  cartSlice.actions;
export const { selectCartLines, selectCartCount, selectCartOpen } = cartSlice.selectors;
export default cartSlice;
