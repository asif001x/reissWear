import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { PAGINATION } from '@shop/shared/constants/pagination';
import Container from '../../../components/ui/Container.jsx';
import Breadcrumbs from '../../../components/ui/Breadcrumbs.jsx';
import Skeleton from '../../../components/ui/Skeleton.jsx';
import {
  flattenCategories,
  useGetBrandQuery,
  useGetBrandsQuery,
  useGetCategoriesQuery,
  useGetCategoryQuery,
  useGetProductsQuery,
} from '../catalogApi.js';
import { parseListingParams, SORT_OPTIONS, updateSearch } from '../catalogParams.js';
import ProductListing from '../components/ProductListing.jsx';
import StoreTitle from '../../store/StoreTitle.jsx';

function NotFound({ what, slug }) {
  return (
    <Container className="max-w-xl space-y-4 py-24 text-center">
      <StoreTitle title={`${what} not found`} />
      <h1 className="font-display text-3xl">{what} not found</h1>
      <p className="text-stone-600">
        We couldn&apos;t find the {what.toLowerCase()} &ldquo;{slug}&rdquo;.
      </p>
      <Link
        to="/products"
        className="inline-block text-sm font-medium underline underline-offset-4"
      >
        Browse all products
      </Link>
    </Container>
  );
}

/**
 * /products (all), /c/:categorySlug (a category and its subcategories) and /brands/:brandSlug.
 * Filters, sort and page are read from the URL; products come from GET /products.
 */
export default function ProductsPage() {
  const { categorySlug, brandSlug } = useParams();
  const { pathname } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const params = parseListingParams(searchParams, { category: categorySlug, brand: brandSlug });

  const tree = useGetCategoriesQuery();
  const brandList = useGetBrandsQuery({ limit: PAGINATION.MAX_LIMIT });
  const categoryQuery = useGetCategoryQuery(categorySlug, { skip: !categorySlug });
  const brandQuery = useGetBrandQuery(brandSlug, { skip: !brandSlug });
  const productsQuery = useGetProductsQuery(params, {
    skip: Boolean(categoryQuery.error || brandQuery.error),
  });

  if (categoryQuery.error?.status === 404) return <NotFound what="Category" slug={categorySlug} />;
  if (brandQuery.error?.status === 404) return <NotFound what="Brand" slug={brandSlug} />;

  const category = categorySlug ? categoryQuery.data : null;
  const brand = brandSlug ? brandQuery.data : null;
  const heading = category ?? brand;
  const title = heading?.name ?? (categorySlug || brandSlug ? '' : 'All products');
  const onChange = (changes) =>
    setSearchParams(new URLSearchParams(updateSearch(searchParams, changes)));
  const filtersActive =
    params.minPrice !== undefined ||
    params.maxPrice !== undefined ||
    params.inStock ||
    (params.brand && !brandSlug);

  return (
    <Container className="space-y-10 py-10 lg:py-14">
      {title && <StoreTitle title={`${heading?.seo?.title ?? title}`} />}
      {heading?.seo?.description && <meta name="description" content={heading.seo.description} />}
      <header className="space-y-4 border-b border-stone-200 pb-8">
        <Breadcrumbs
          items={[
            { label: 'Home', to: '/' },
            ...(categorySlug || brandSlug
              ? [
                  { label: 'Shop', to: '/products' },
                  ...(category?.ancestors ?? []).map((a) => ({
                    label: a.name,
                    to: `/c/${a.slug}`,
                  })),
                  { label: title || (brandSlug ? 'Brand' : 'Category') },
                ]
              : [{ label: 'Shop' }]),
          ]}
        />
        {title ? (
          <h1 className="font-display text-4xl text-stone-900 sm:text-5xl">{title}</h1>
        ) : (
          <Skeleton className="h-12 w-64" />
        )}
        <p className="max-w-2xl text-stone-600">
          {heading
            ? heading.description
            : categorySlug || brandSlug
              ? ' '
              : 'Everything in the collection.'}
        </p>
        {category?.children?.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="Subcategories">
            {category.children.map((child) => (
              <li key={child.slug}>
                <Link
                  to={`/c/${child.slug}`}
                  className="inline-block border border-stone-300 px-3 py-1.5 text-sm hover:border-stone-900"
                >
                  {child.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </header>

      <ProductListing
        params={params}
        categories={flattenCategories(tree.data?.tree)}
        brands={brandList.data?.items ?? []}
        brandLocked={Boolean(brandSlug)}
        categoryHref={(slug) =>
          brandSlug
            ? `/brands/${brandSlug}${updateSearch(searchParams, { category: slug ?? undefined })}`
            : `${slug ? `/c/${slug}` : '/products'}${updateSearch(searchParams, {})}`
        }
        sortOptions={SORT_OPTIONS}
        result={productsQuery}
        onChange={onChange}
        hrefForPage={(page) =>
          `${pathname}${updateSearch(searchParams, { page: page > 1 ? page : undefined })}`
        }
        emptyState={
          <div className="space-y-3 py-16 text-center">
            <p className="font-display text-2xl">No products found</p>
            <p className="text-sm text-stone-600">
              {filtersActive
                ? 'Nothing matches these filters. Try a different brand or price range, or include sold-out items.'
                : 'There is nothing here yet.'}
            </p>
            {filtersActive && (
              <button
                type="button"
                onClick={() =>
                  onChange({
                    minPrice: undefined,
                    maxPrice: undefined,
                    inStock: undefined,
                    ...(brandSlug ? {} : { brand: undefined }),
                  })
                }
                className="text-sm font-medium underline underline-offset-4"
              >
                Clear filters
              </button>
            )}
          </div>
        }
      />
    </Container>
  );
}
