import { useState } from 'react';
import { config } from '../../lib/config.js';
import { optimizedSources } from '../../lib/optimizedImage.js';
import { useImageOptimization } from '../../features/store/storeIdentity.js';

/**
 * A shop image: sent through the host's image optimiser when the admin turned it on
 * (/admin/settings → Images) and this build has one (VITE_IMAGE_OPTIMIZER=vercel); otherwise
 * the stored image as it is. An image that already has a `srcSet` (the built-in photos) is
 * left alone. If the optimiser fails (e.g. quota reached), the original image is shown.
 * `sizes` tells the browser how wide the image is shown; `maxWidth` caps the widths offered.
 */
export default function ShopImage({ src, srcSet, sizes, maxWidth, onError, ...rest }) {
  const setting = useImageOptimization();
  const [failedSrc, setFailedSrc] = useState(null);
  const optimized =
    !srcSet && failedSrc !== src
      ? optimizedSources(src, setting, { optimizer: config.imageOptimizer, maxWidth })
      : null;

  if (!optimized) {
    return (
      <img
        src={src}
        srcSet={srcSet}
        sizes={srcSet ? sizes : undefined}
        onError={onError}
        {...rest}
      />
    );
  }
  return (
    <img
      src={optimized.src}
      srcSet={optimized.srcSet}
      sizes={sizes}
      onError={(event) => {
        setFailedSrc(src);
        onError?.(event);
      }}
      {...rest}
    />
  );
}
