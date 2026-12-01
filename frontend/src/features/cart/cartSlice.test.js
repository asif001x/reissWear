import { describe, expect, it } from 'vitest';
import cartSlice, {
  cartClosed,
  itemAdded,
  itemRemoved,
  MAX_LINES,
  quantityChanged,
  selectCartCount,
} from './cartSlice.js';

const reduce = (actions, state) => actions.reduce(cartSlice.reducer, state);
const count = (state) => selectCartCount({ cart: state });

describe('cartSlice', () => {
  it('keeps one line per product variant, merges repeats, leaves the drawer to the caller', () => {
    const state = reduce([
      itemAdded({ slug: 'hoodie', sku: 'H-S', maxQuantity: 10 }),
      itemAdded({ slug: 'hoodie', sku: 'H-S', quantity: 2, maxQuantity: 10 }),
      itemAdded({ slug: 'hoodie', sku: 'H-M', maxQuantity: 10 }),
    ]);
    expect(state.lines).toEqual([
      { slug: 'hoodie', sku: 'H-S', quantity: 3 },
      { slug: 'hoodie', sku: 'H-M', quantity: 1 },
    ]);
    expect(state.isOpen).toBe(false);
    expect(count(state)).toBe(4);
  });

  it('never stores a price; never exceeds availability, the line maximum or the line count', () => {
    let state = reduce([
      itemAdded({ slug: 'lamp', sku: 'L', quantity: 5, maxQuantity: 3, price: 1 }),
      itemAdded({ slug: 'mug', sku: 'M', quantity: 50, maxQuantity: 100 }),
      itemAdded({ slug: 'poncho', sku: 'P', maxQuantity: 0 }),
      itemAdded({ slug: 'no-sku', maxQuantity: 5 }),
    ]);
    expect(state.lines).toEqual([
      { slug: 'lamp', sku: 'L', quantity: 3 },
      { slug: 'mug', sku: 'M', quantity: 10 },
    ]);
    for (let i = 0; i < MAX_LINES + 5; i += 1) {
      state = reduce([itemAdded({ slug: `p-${i}`, sku: `S-${i}`, maxQuantity: 1 })], state);
    }
    expect(state.lines).toHaveLength(MAX_LINES);
  });

  it('changes quantities within bounds and removes lines', () => {
    let state = reduce([itemAdded({ slug: 'mug', sku: 'M', quantity: 2, maxQuantity: 4 })]);
    state = reduce(
      [quantityChanged({ slug: 'mug', sku: 'M', quantity: 0, maxQuantity: 4 })],
      state,
    );
    expect(state.lines[0].quantity).toBe(1);
    state = reduce(
      [quantityChanged({ slug: 'mug', sku: 'M', quantity: 9, maxQuantity: 4 })],
      state,
    );
    expect(state.lines[0].quantity).toBe(4);
    state = reduce([itemRemoved({ slug: 'mug', sku: 'M' }), cartClosed()], state);
    expect(state).toEqual({ lines: [], isOpen: false });
  });
});
