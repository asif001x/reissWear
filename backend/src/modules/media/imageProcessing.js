import sharp from 'sharp';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ApiError } from '../../lib/ApiError.js';

/**
 * Upload content checks (docs/SECURITY.md §8). The client's MIME type and file name are
 * ignored: the type is read from the file's own bytes, the image is fully decoded (so a file
 * that only *starts* like an image is refused), and what is stored is a fresh re-encode. Every
 * stored image is WebP without metadata (EXIF, GPS, ICC comments are dropped).
 */

// Decompression-bomb guard: refuse images above this many pixels before decoding them.
export const MAX_INPUT_PIXELS = 40_000_000;
// Stored images fit inside this box (aspect ratio kept, never enlarged).
export const MAX_EDGE = 2000;
const WEBP_QUALITY = 82;

const startsWith = (buffer, bytes, offset = 0) =>
  buffer.length >= offset + bytes.length && bytes.every((byte, i) => buffer[offset + i] === byte);
const ascii = (buffer, start, end) => buffer.subarray(start, end).toString('latin1');

/**
 * The image type according to the file's signature, or null. Only these four are accepted;
 * SVG (can carry scripts), GIF, TIFF, HEIC, PDF and everything else are refused here, before
 * any decoder sees the bytes.
 * @param {Buffer} buffer
 * @returns {'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif' | null}
 */
export function sniffImageType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (ascii(buffer, 0, 4) === 'RIFF' && ascii(buffer, 8, 12) === 'WEBP') return 'image/webp';
  // ISO-BMFF: [size]['ftyp'][major brand][minor version][compatible brands...]
  if (ascii(buffer, 4, 8) === 'ftyp') {
    const boxSize = buffer.readUInt32BE(0);
    const end = Math.min(boxSize >= 16 ? boxSize : 16, buffer.length, 64);
    const brands = [ascii(buffer, 8, 12)];
    for (let i = 16; i + 4 <= end; i += 4) brands.push(ascii(buffer, i, i + 4));
    if (brands.includes('avif') || brands.includes('avis')) return 'image/avif';
  }
  return null;
}

// What libvips must report after decoding, for each signature.
const DECODED_FORMAT = {
  'image/jpeg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'heif',
};

const invalidImage = (message = 'Upload a JPEG, PNG, WebP or AVIF image') =>
  new ApiError(400, ERROR_CODES.INVALID_IMAGE, message, [{ path: 'file', message }]);

/**
 * Validates and re-encodes an uploaded image.
 * @param {Buffer} buffer the raw upload
 * @returns {Promise<{ buffer: Buffer, mimeType: 'image/webp', width: number, height: number,
 *   sizeBytes: number, sourceType: string }>}
 */
export async function processImage(buffer) {
  const sourceType = sniffImageType(buffer);
  if (!sourceType) throw invalidImage();

  let metadata;
  try {
    metadata = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  } catch {
    throw invalidImage('This file is not a readable image');
  }
  const formatMatches =
    metadata.format === DECODED_FORMAT[sourceType] &&
    (sourceType !== 'image/avif' || metadata.compression === 'av1');
  if (!formatMatches) throw invalidImage();
  if (!metadata.width || !metadata.height) throw invalidImage('This file is not a readable image');
  if (metadata.width * metadata.height > MAX_INPUT_PIXELS) {
    throw invalidImage('This image is too large. Use one under 40 megapixels.');
  }

  try {
    const { data, info } = await sharp(buffer, {
      limitInputPixels: MAX_INPUT_PIXELS,
      // Refuse truncated or corrupt files instead of storing a partial image.
      failOn: 'error',
    })
      .rotate() // apply the EXIF orientation before the metadata is dropped
      .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer({ resolveWithObject: true });
    return {
      buffer: data,
      mimeType: 'image/webp',
      width: info.width,
      height: info.height,
      sizeBytes: info.size,
      sourceType,
    };
  } catch {
    throw invalidImage('This image is damaged or incomplete');
  }
}
