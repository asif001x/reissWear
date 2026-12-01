import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { IMAGE_WIDTHS, optimizedSources } from './optimizedImage.js';

const URL_ = 'https://mern-ecommerce-2027.s3.eu-north-1.amazonaws.com/public/abc.webp';
const ON = { enabled: true, quality: 70 };
const vercel = { optimizer: 'vercel' };

describe('optimizedSources', () => {
  it('builds Vercel image URLs for every width up to maxWidth, with the quality', () => {
    const result = optimizedSources(URL_, ON, { ...vercel, maxWidth: 400 });
    const encoded = encodeURIComponent(URL_);
    expect(result.src).toBe(`/_vercel/image?url=${encoded}&w=384&q=70`);
    expect(result.srcSet).toBe(
      [96, 256, 384].map((w) => `/_vercel/image?url=${encoded}&w=${w}&q=70 ${w}w`).join(', '),
    );
  });

  it('offers every width by default and at least the smallest one', () => {
    expect(optimizedSources(URL_, ON, vercel).srcSet.split(', ')).toHaveLength(IMAGE_WIDTHS.length);
    expect(optimizedSources(URL_, ON, { ...vercel, maxWidth: 10 }).src).toContain('&w=96&');
  });

  it('leaves images alone when OFF, without an optimiser, or for non-https URLs', () => {
    expect(optimizedSources(URL_, { enabled: false, quality: 70 }, vercel)).toBeNull();
    expect(optimizedSources(URL_, ON, { optimizer: null })).toBeNull();
    expect(optimizedSources('/local/photo.jpg', ON, vercel)).toBeNull();
    expect(optimizedSources('http://example.com/a.jpg', ON, vercel)).toBeNull();
    expect(optimizedSources(undefined, ON, vercel)).toBeNull();
  });
});

describe('frontend/vercel.json', () => {
  const vercelJson = JSON.parse(
    readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../vercel.json'), 'utf8'),
  );

  it('allows exactly the widths the shop asks for (Vercel refuses any other width)', () => {
    expect(vercelJson.images.sizes).toEqual([...IMAGE_WIDTHS]);
  });

  it('only optimises the public images of the shop bucket over https', () => {
    expect(vercelJson.images.remotePatterns).toEqual([
      expect.objectContaining({ protocol: 'https', pathname: '/public/**' }),
    ]);
  });
});
