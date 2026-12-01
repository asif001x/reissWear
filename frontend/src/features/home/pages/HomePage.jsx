import { lazy, Suspense } from 'react';
import { Link } from 'react-router';
import Container from '../../../components/ui/Container.jsx';
import ErrorState from '../../../components/common/ErrorState.jsx';
import { HERO_IMAGE, PROMO_IMAGE } from '../../../content/storeContent.js';
import { useGetCategoriesQuery, useGetProductsQuery } from '../../catalog/catalogApi.js';
import CategoryTiles from '../../catalog/components/CategoryTiles.jsx';
import ProductRail from '../../catalog/components/ProductRail.jsx';
import { ProductGridSkeleton } from '../../catalog/components/ProductGrid.jsx';
import HeroSection from '../components/HeroSection.jsx';
import HeroSlider from '../components/HeroSlider.jsx';
import PromoBanner from '../components/PromoBanner.jsx';
import ValueProps from '../components/ValueProps.jsx';
import StoreTitle from '../../store/StoreTitle.jsx';
import {
  useHomeHero,
  useHomeNewsletter,
  useHomePromo,
  useHomeValueProps,
  useStoreIdentity,
} from '../../store/storeIdentity.js';

// Below the fold, and it brings react-hook-form + zod: keep them out of the entry bundle.
const NewsletterSignup = lazy(() => import('../components/NewsletterSignup.jsx'));

// Home page tiles: top-level categories that have an image, in the admin's order. Categories
// have no "featured" flag; this is the smallest choice that needs no model change.
const HOME_CATEGORY_TILES = 5;

const railProps = (query) => ({
  products: query.data?.items,
  isLoading: query.isLoading,
  error: query.error,
  onRetry: query.refetch,
});

/**
 * The banner chosen in /admin/settings: the admin's image slider, or the built-in design. An
 * empty block of the built-in banner's height while the setting loads (no flash of the wrong
 * banner).
 */
function HomeHero({ hero, title }) {
  if (!hero)
    return (
      <div className="aspect-4/3 bg-canvas lg:aspect-auto lg:min-h-[640px]" aria-hidden="true" />
    );
  if (hero.mode === 'slider' && hero.slides.length > 0) {
    return <HeroSlider slides={hero.slides} intervalSeconds={hero.intervalSeconds} title={title} />;
  }
  // The admin's photo, or the built-in one (with the admin's alt text).
  const image = hero.image
    ? { src: hero.image.url, alt: hero.imageAlt }
    : { ...HERO_IMAGE, alt: hero.imageAlt || HERO_IMAGE.alt };
  return <HeroSection content={hero} image={image} />;
}

/** The promo banner: the admin's photo, or the built-in one (with the admin's alt text). */
const promoImage = (promo) =>
  promo.image
    ? { src: promo.image.url, alt: promo.imageAlt }
    : { ...PROMO_IMAGE, alt: promo.imageAlt || PROMO_IMAGE.alt };

export default function HomePage() {
  const categories = useGetCategoriesQuery();
  // Products marked "Featured" in the admin (products.isFeatured).
  const featured = useGetProductsQuery({ featured: true, sort: 'newest', limit: 4 });
  const newArrivals = useGetProductsQuery({ sort: 'newest', limit: 4 });
  // Most units sold (orders that are not cancelled); only products that have sold at all.
  const bestSellers = useGetProductsQuery({ sold: true, sort: 'best-selling', limit: 4 });
  // Products priced below their compare-at price. There is no sale end time in the data, so
  // there is no countdown: the section lists real discounts only.
  const flashSale = useGetProductsQuery({ onSale: true, sort: 'featured', limit: 4 });
  const tiles = (categories.data?.tree ?? []).filter((c) => c.image).slice(0, HOME_CATEGORY_TILES);
  const noFeatured = featured.isSuccess && featured.data.items.length === 0;
  const noFlashSale = flashSale.isSuccess && flashSale.data.items.length === 0;
  const noBestSellers = bestSellers.isSuccess && bestSellers.data.items.length === 0;
  const { description, name } = useStoreIdentity();
  const hero = useHomeHero();
  // Both can be turned off in /admin/settings; `null` while the settings load.
  const promo = useHomePromo();
  const newsletter = useHomeNewsletter();
  const valueProps = useHomeValueProps();

  return (
    <>
      <StoreTitle />
      {description && <meta name="description" content={description} />}
      <HomeHero hero={hero} title={name} />

      <Container className="space-y-24 py-20 lg:space-y-32 lg:py-28">
        {!noFlashSale && (
          <ProductRail
            title="Flash sale"
            eyebrow="Deals"
            viewAll={{ label: 'View all deals', to: '/products?onSale=true' }}
            {...railProps(flashSale)}
          />
        )}

        <section aria-labelledby="categories-title" className="space-y-8">
          <div className="space-y-2">
            <p className="text-xs font-semibold tracking-[0.2em] text-brand-600 uppercase">
              Browse
            </p>
            <h2 id="categories-title" className="font-display text-3xl text-stone-900 sm:text-4xl">
              Shop by category
            </h2>
          </div>
          {categories.isLoading && <ProductGridSkeleton count={4} label="Loading categories…" />}
          {categories.error && (
            <ErrorState
              title="Couldn't load categories"
              error={categories.error}
              onRetry={categories.refetch}
            />
          )}
          {tiles.length > 0 && <CategoryTiles categories={tiles} />}
          {categories.isSuccess && tiles.length === 0 && (
            <p className="text-sm text-stone-600">
              Categories appear here once they are set up.{' '}
              <Link to="/products" className="underline underline-offset-4">
                Browse all products
              </Link>
            </p>
          )}
        </section>

        {!noFeatured && (
          <ProductRail
            title="Editor's picks"
            eyebrow="Featured"
            viewAll={{ label: 'Shop all', to: '/products' }}
            {...railProps(featured)}
          />
        )}

        {!noBestSellers && (
          <ProductRail
            title="Best sellers"
            eyebrow="Most loved"
            viewAll={{ label: 'Shop best sellers', to: '/products?sort=best-selling' }}
            {...railProps(bestSellers)}
          />
        )}

        <ProductRail
          title="New arrivals"
          eyebrow="Just in"
          viewAll={{ label: 'View new arrivals', to: '/products?sort=newest' }}
          {...railProps(newArrivals)}
        />
      </Container>

      {promo?.enabled && <PromoBanner content={promo} image={promoImage(promo)} />}

      {valueProps?.enabled && valueProps.items.length > 0 && (
        <ValueProps items={valueProps.items} />
      )}
      {newsletter?.enabled && (
        <Suspense fallback={<div className="h-72 bg-stone-900" aria-hidden="true" />}>
          <NewsletterSignup content={newsletter} />
        </Suspense>
      )}
    </>
  );
}
