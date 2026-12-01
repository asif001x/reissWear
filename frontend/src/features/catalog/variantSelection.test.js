import { describe, expect, it } from 'vitest';
import { hoodieDetail, teeDetail } from './test/fixtures.js';
import { findVariant, initialSelection, selectValue, valueStates } from './variantSelection.js';

const hoodie = hoodieDetail();

describe('variant selection', () => {
  it('a simple product always has its single variant', () => {
    const tee = teeDetail();
    expect(findVariant(tee, {})).toBe(tee.variants[0]);
    expect(initialSelection(tee)).toEqual({});
  });

  it('starts from a valid SKU, else from the first variant in stock', () => {
    expect(initialSelection(hoodie, 'H-L-BLUE')).toEqual({ Size: 'L', Color: 'Blue' });
    expect(initialSelection(hoodie, 'FAKE')).toEqual({ Size: 'S', Color: 'Red' });
    const allOut = hoodieDetail({
      variants: hoodie.variants.map((v) => ({ ...v, availability: 'out_of_stock' })),
    });
    expect(initialSelection(allOut)).toEqual({ Size: 'S', Color: 'Red' });
  });

  it('finds only real variants; partial or impossible selections give none', () => {
    expect(findVariant(hoodie, { Size: 'M', Color: 'Blue' }).sku).toBe('H-M-BLUE');
    expect(findVariant(hoodie, { Size: 'S', Color: 'Blue' })).toBeNull();
    expect(findVariant(hoodie, { Size: 'S' })).toBeNull();
    expect(findVariant(hoodie, { Size: 'XL', Color: 'Red' })).toBeNull();
  });

  it('reports which values exist with the rest of the selection, and which are in stock', () => {
    expect(valueStates(hoodie, { Size: 'S', Color: 'Red' }, 'Size')).toEqual([
      { value: 'S', exists: true, inStock: true },
      { value: 'M', exists: true, inStock: false },
      { value: 'L', exists: false, inStock: false },
    ]);
  });

  it('choosing a value always lands on a real variant', () => {
    // S + Blue does not exist: switch to a Blue variant in stock.
    expect(selectValue(hoodie, { Size: 'S', Color: 'Red' }, 'Color', 'Blue')).toEqual({
      Size: 'M',
      Color: 'Blue',
    });
    // A combination that exists is kept as chosen, even when sold out.
    expect(selectValue(hoodie, { Size: 'M', Color: 'Blue' }, 'Color', 'Red')).toEqual({
      Size: 'M',
      Color: 'Red',
    });
    // A value no variant has changes nothing.
    expect(selectValue(hoodie, { Size: 'S', Color: 'Red' }, 'Size', 'XL')).toEqual({
      Size: 'S',
      Color: 'Red',
    });
  });
});
