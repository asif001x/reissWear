import sharp from 'sharp';
import { fakeS3 } from './fakeS3.js';

// TEST FIXTURES for the catalogue modules. Images are generated, never read from disk.

/** A real PNG (or another format) of the given size. */
export const testImage = ({ width = 64, height = 48, format = 'png', color = '#c0392b' } = {}) =>
  sharp({ create: { width, height, channels: 3, background: color } })
    .toFormat(format)
    .toBuffer();

/** Objects currently in the fake bucket's public prefix (tests/helpers/fakeS3.js). */
export async function storedFiles() {
  return fakeS3.keys('public/');
}

export const objectIdLike = 'a'.repeat(24);

let imageCounter = 0;

/**
 * TEST FIXTURE: gives a product a gallery image without going through the upload endpoint
 * (product image uploads have their own tests). Returns the image subdocument id.
 */
export async function attachTestImage(productId) {
  const { Media } = await import('../../src/modules/media/media.model.js');
  const { Product } = await import('../../src/modules/products/product.model.js');
  imageCounter += 1;
  const key = `${imageCounter.toString(16).padStart(32, '0')}.webp`;
  const media = await Media.create({
    provider: 's3',
    key,
    url: `https://cdn.test.example/public/${key}`,
    mimeType: 'image/webp',
    sizeBytes: 100,
    width: 10,
    height: 10,
    usage: [{ entityType: 'product', entityId: productId }],
  });
  const product = await Product.findById(productId);
  product.images.push({ media: media._id, url: media.url, alt: '', width: 10, height: 10 });
  await product.save();
  return product.images.at(-1)._id.toString();
}
