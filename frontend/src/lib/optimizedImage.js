/**
 * Widths the host resizes images to. Vercel only accepts widths listed in `images.sizes` of
 * frontend/vercel.json: keep both lists the same (a test checks it). Few widths = few
 * transformations to pay for.
 */
export const IMAGE_WIDTHS = Object.freeze([96, 256, 384, 640, 828, 1200, 1920]);

const optimizerUrl = (url, width, quality) =>
  `/_vercel/image?url=${encodeURIComponent(url)}&w=${width}&q=${quality}`;

/**
 * `src` and `srcSet` through the host's image optimiser (Vercel: resized, compressed, WebP or
 * AVIF where the browser takes it), or null to use the image as it is: when the setting is OFF,
 * when this build has no optimiser, or for an image that is not a full https URL.
 * @param {string} url the stored image URL (S3 / CDN)
 * @param {{ enabled: boolean, quality: number }} setting `imageOptimization` (public settings)
 * @param {{ optimizer: 'vercel' | null, maxWidth?: number }} options largest width worth
 *   sending (about twice the largest size the image is shown at)
 */
export function optimizedSources(url, setting, { optimizer, maxWidth = 1920 }) {
  if (!setting?.enabled || optimizer !== 'vercel') return null;
  if (typeof url !== 'string' || !url.startsWith('https://')) return null;
  const widths = IMAGE_WIDTHS.filter((w) => w <= maxWidth);
  if (!widths.length) widths.push(IMAGE_WIDTHS[0]);
  return {
    src: optimizerUrl(url, widths.at(-1), setting.quality),
    srcSet: widths.map((w) => `${optimizerUrl(url, w, setting.quality)} ${w}w`).join(', '),
  };
}
