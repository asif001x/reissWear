import { Link } from 'react-router';
import ShopImage from '../../../components/ui/ShopImage.jsx';

const ctaBase =
  'inline-flex h-12 items-center justify-center px-7 text-sm font-medium transition-colors';

/**
 * The built-in banner: copy on a warm neutral panel, a photo alongside. The text, buttons and
 * photo come from /admin/settings (Home page banner); a button without a label is not shown.
 * Everything is plain text.
 */
export default function HeroSection({ content, image }) {
  const buttons = [
    {
      label: content.primaryCtaLabel,
      to: content.primaryCtaLink,
      className: 'bg-stone-900 text-white hover:bg-stone-800',
    },
    {
      label: content.secondaryCtaLabel,
      to: content.secondaryCtaLink,
      className: 'border border-stone-900 text-stone-900 hover:bg-stone-900 hover:text-white',
    },
  ].filter((b) => b.label && b.to);

  return (
    <section className="grid bg-canvas lg:min-h-[640px] lg:grid-cols-2">
      <div className="relative aspect-4/3 lg:order-2 lg:aspect-auto">
        <ShopImage
          src={image.src}
          srcSet={image.srcSet}
          sizes="(min-width: 1024px) 50vw, 100vw"
          alt={image.alt}
          fetchPriority="high"
          className="absolute inset-0 size-full object-cover"
        />
      </div>
      <div className="flex items-center px-6 py-14 sm:px-12 lg:px-16 xl:px-24">
        <div className="max-w-lg space-y-6">
          {content.eyebrow && (
            <p className="text-xs font-semibold tracking-[0.25em] text-brand-600 uppercase">
              {content.eyebrow}
            </p>
          )}
          <h1 className="font-display text-4xl leading-[1.08] text-stone-900 sm:text-5xl xl:text-6xl">
            {content.title}
          </h1>
          {content.body && (
            <p className="text-base leading-relaxed whitespace-pre-line text-stone-600 sm:text-lg">
              {content.body}
            </p>
          )}
          {buttons.length > 0 && (
            <div className="flex flex-wrap gap-3 pt-2">
              {buttons.map((b) => (
                <Link key={b.label + b.to} to={b.to} className={`${ctaBase} ${b.className}`}>
                  {b.label}
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
