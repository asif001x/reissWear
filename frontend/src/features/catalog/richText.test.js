import { describe, expect, it } from 'vitest';
import { parseRichText } from './richText.js';

describe('parseRichText', () => {
  it('splits paragraphs on blank lines, keeps single line breaks and groups bullets', () => {
    const text = [
      'Elevate your winter wardrobe.',
      'Ideal for smart casual.',
      '',
      '- **Fine Fabric** – সূক্ষ্ম টেক্সচার',
      '• Stand collar',
      '* Stripes',
      '',
      'Care: hand wash.',
    ].join('\r\n');
    expect(parseRichText(text)).toEqual([
      { type: 'paragraph', lines: ['Elevate your winter wardrobe.', 'Ideal for smart casual.'] },
      { type: 'list', items: ['**Fine Fabric** – সূক্ষ্ম টেক্সচার', 'Stand collar', 'Stripes'] },
      { type: 'paragraph', lines: ['Care: hand wash.'] },
    ]);
  });

  it('a hyphen inside a line is not a bullet; empty text has no blocks', () => {
    expect(parseRichText('Size - M\n-not a bullet')).toEqual([
      { type: 'paragraph', lines: ['Size - M', '-not a bullet'] },
    ]);
    expect(parseRichText('')).toEqual([]);
    expect(parseRichText(undefined)).toEqual([]);
  });
});
