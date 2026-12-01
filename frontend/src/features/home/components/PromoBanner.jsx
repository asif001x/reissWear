import { Link } from 'react-router';
import Icon from '../../../components/ui/Icon.jsx';
import ShopImage from '../../../components/ui/ShopImage.jsx';

/**
 * Full-width image with a solid copy panel (keeps text contrast independent of the photo).
 * `content` is the admin's `homePromo` setting; an empty small heading, text or button label
 * hides that part.
 */
export default function PromoBanner({ content, image }) {
  return (
    <section aria-labelledby="promo-title" className="relative overflow-hidden">
      <div className="relative aspect-4/3 sm:aspect-16/7">
        <ShopImage
          src={image.src}
          srcSet={image.srcSet}
          sizes="100vw"
          alt={image.alt}
          loading="lazy"
          decoding="async"
          className="absolute inset-0 size-full object-cover"
        />
      </div>
      <div className="relative -mt-16 px-4 sm:absolute sm:inset-y-0 sm:left-0 sm:mt-0 sm:flex sm:items-center sm:px-10 lg:px-16">
        <div className="max-w-md space-y-4 bg-white p-8 shadow-sm sm:p-10">
          {content.eyebrow && (
            <p className="text-xs font-semibold tracking-[0.25em] text-brand-600 uppercase">
              {content.eyebrow}
            </p>
          )}
          <h2
            id="promo-title"
            className="font-display text-3xl leading-tight text-stone-900 sm:text-4xl"
          >
            {content.title}
          </h2>
          {content.body && (
            <p className="text-sm leading-relaxed whitespace-pre-line text-stone-600">
              {content.body}
            </p>
          )}
          {content.ctaLabel && content.ctaLink && (
            <Link
              to={content.ctaLink}
              className="group inline-flex items-center gap-2 border-b border-stone-900 pb-1 text-sm font-medium text-stone-900"
            >
              {content.ctaLabel}
              <Icon
                name="arrowRight"
                className="size-4 transition-transform group-hover:translate-x-0.5"
              />
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
