import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import Container from '../../../components/ui/Container.jsx';
import Icon from '../../../components/ui/Icon.jsx';
import { cn } from '../../../lib/cn.js';
import ShopImage from '../../../components/ui/ShopImage.jsx';

const DEFAULT_RATIO = '4 / 1';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const controlClass =
  'flex size-9 items-center justify-center rounded-full bg-white/80 text-stone-900 shadow-sm ' +
  'transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 ' +
  'focus-visible:outline-white';

/**
 * The admin's banner images (/admin/settings → Home page banner), shown one at a time and
 * changed automatically every `intervalSeconds`. Rotation pauses while the pointer or keyboard
 * focus is on the banner, can be paused with the button (WCAG 2.2.2), and does not start on
 * its own for visitors who prefer reduced motion. The banner keeps the first image's shape.
 */
export default function HeroSlider({ slides, intervalSeconds, title }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(prefersReducedMotion);
  const [holding, setHolding] = useState(false);
  const count = slides.length;
  const current = index < count ? index : 0;
  const rotating = count > 1 && !paused && !holding;

  useEffect(() => {
    if (!rotating) return undefined;
    // Restarts after every change, so a manual move gets a full interval too.
    const timer = setTimeout(() => setIndex((i) => (i + 1) % count), intervalSeconds * 1000);
    return () => clearTimeout(timer);
  }, [rotating, current, count, intervalSeconds]);

  const go = (next) => setIndex((next + count) % count);
  const first = slides[0]?.image;
  const ratio = first?.width && first?.height ? `${first.width} / ${first.height}` : DEFAULT_RATIO;

  return (
    <Container className="pt-6 sm:pt-8">
      <section
        aria-roledescription="carousel"
        aria-label="Featured"
        className="relative overflow-hidden bg-stone-100"
        style={{ aspectRatio: ratio }}
        onMouseEnter={() => setHolding(true)}
        onMouseLeave={() => setHolding(false)}
        onFocus={() => setHolding(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setHolding(false);
        }}
      >
        {/* The page's main heading: the banner images carry their own text. */}
        <h1 className="sr-only">{title}</h1>
        <div aria-live={rotating ? 'off' : 'polite'}>
          {slides.map((slide, i) => {
            const active = i === current;
            const image = (
              <ShopImage
                src={slide.image.url}
                sizes="100vw"
                alt={slide.alt}
                width={slide.image.width ?? undefined}
                height={slide.image.height ?? undefined}
                fetchPriority={i === 0 ? 'high' : undefined}
                loading={i === 0 ? 'eager' : 'lazy'}
                className="size-full object-cover"
              />
            );
            return (
              <div
                key={`${slide.image.mediaId}-${i}`}
                role="group"
                aria-roledescription="slide"
                aria-label={`${i + 1} of ${count}`}
                aria-hidden={!active}
                inert={!active}
                className={cn(
                  'absolute inset-0 transition-opacity duration-700 motion-reduce:transition-none',
                  active ? 'opacity-100' : 'opacity-0',
                )}
              >
                {slide.link ? (
                  <Link to={slide.link} className="block size-full">
                    {image}
                  </Link>
                ) : (
                  image
                )}
              </div>
            );
          })}
        </div>

        {count > 1 && (
          <>
            <button
              type="button"
              onClick={() => go(current - 1)}
              className={cn(controlClass, 'absolute top-1/2 left-3 -translate-y-1/2')}
            >
              <Icon name="chevronLeft" label="Previous image" className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => go(current + 1)}
              className={cn(controlClass, 'absolute top-1/2 right-3 -translate-y-1/2')}
            >
              <Icon name="chevronRight" label="Next image" className="size-4" />
            </button>
            <div className="absolute inset-x-0 bottom-3 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                className={cn(controlClass, 'size-7')}
              >
                <Icon
                  name={paused ? 'play' : 'pause'}
                  label={paused ? 'Play the slideshow' : 'Pause the slideshow'}
                  className="size-3.5"
                />
              </button>
              <div className="flex gap-2">
                {slides.map((slide, i) => (
                  <button
                    key={`${slide.image.mediaId}-${i}`}
                    type="button"
                    aria-label={`Show image ${i + 1}`}
                    aria-current={i === current ? 'true' : undefined}
                    onClick={() => go(i)}
                    className={cn(
                      'h-2 rounded-full shadow-sm transition-all',
                      i === current ? 'w-6 bg-white' : 'w-2 bg-white/60 hover:bg-white/90',
                    )}
                  />
                ))}
              </div>
            </div>
          </>
        )}
      </section>
    </Container>
  );
}
