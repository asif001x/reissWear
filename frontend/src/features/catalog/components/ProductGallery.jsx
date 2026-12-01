import { useState } from 'react';
import Icon from '../../../components/ui/Icon.jsx';
import { cn } from '../../../lib/cn.js';
import ShopImage from '../../../components/ui/ShopImage.jsx';

const navButton =
  'absolute top-1/2 flex size-10 -translate-y-1/2 items-center justify-center bg-white/90 text-stone-900 shadow-sm hover:bg-white';

/**
 * Main image with previous/next buttons and selectable thumbnails (vertical on desktop,
 * horizontal on mobile). `focusUrl`: show that image (e.g. the chosen variant's) when it is
 * part of the gallery. Images are the API's `{ url, alt }`.
 */
export default function ProductGallery({ images, productName, focusUrl }) {
  const [selected, setSelected] = useState(0);
  const [lastFocus, setLastFocus] = useState(focusUrl);
  if (focusUrl !== lastFocus) {
    setLastFocus(focusUrl);
    const index = images.findIndex((img) => img.url === focusUrl);
    if (index >= 0) setSelected(index);
  }

  if (!images.length) {
    return <div className="mx-auto h-[400px] w-[350px] max-w-full bg-canvas lg:mx-0" />;
  }
  const index = Math.min(selected, images.length - 1);
  const image = images[index];
  const go = (delta) => setSelected((index + delta + images.length) % images.length);
  const altOf = (img, i) => img.alt || `${productName}, image ${i + 1}`;

  return (
    // The main image is 350 × 400px on every screen (narrower only on very small phones),
    // centred on phones.
    <div className="mx-auto flex w-fit max-w-full flex-col-reverse gap-3 lg:mx-0 lg:flex-row lg:gap-4">
      {images.length > 1 && (
        <ul
          className="flex max-w-[350px] gap-3 overflow-x-auto lg:max-h-[400px] lg:w-20 lg:max-w-none lg:flex-col lg:overflow-y-auto"
          aria-label="Product images"
        >
          {images.map((thumb, i) => (
            <li key={`${thumb.url}-${i}`} className="w-20 shrink-0 lg:w-full">
              <button
                type="button"
                onClick={() => setSelected(i)}
                aria-label={`Show image ${i + 1} of ${images.length}`}
                aria-pressed={i === index}
                className={cn(
                  'block aspect-4/5 w-full overflow-hidden bg-canvas ring-offset-2 transition',
                  i === index ? 'ring-1 ring-stone-900' : 'opacity-70 hover:opacity-100',
                )}
              >
                <ShopImage
                  src={thumb.url}
                  sizes="96px"
                  maxWidth={256}
                  alt=""
                  loading="lazy"
                  className="size-full object-cover"
                />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="relative h-[400px] w-[350px] max-w-full shrink-0 overflow-hidden bg-canvas">
        <ShopImage
          src={image.url}
          sizes="350px"
          maxWidth={828}
          alt={altOf(image, index)}
          fetchPriority="high"
          className="absolute inset-0 size-full object-cover"
        />
        {images.length > 1 && (
          <>
            <button type="button" onClick={() => go(-1)} className={cn(navButton, 'left-3')}>
              <Icon name="chevronLeft" label="Previous image" />
            </button>
            <button type="button" onClick={() => go(1)} className={cn(navButton, 'right-3')}>
              <Icon name="chevronRight" label="Next image" />
            </button>
            <p className="sr-only" aria-live="polite">
              Image {index + 1} of {images.length}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
