import { Link, useSearchParams } from 'react-router';
import { PAGINATION } from '@shop/shared/constants/pagination';
import Container from '../../../components/ui/Container.jsx';
import Breadcrumbs from '../../../components/ui/Breadcrumbs.jsx';
import {
  flattenCategories,
  useGetBrandsQuery,
  useGetCategoriesQuery,
  useGetProductsQuery,
} from '../catalogApi.js';
import {
  parseListingParams,
  RELEVANCE_SORT,
  SORT_OPTIONS,
  updateSearch,
} from '../catalogParams.js';
import ProductListing from '../components/ProductListing.jsx';
import SearchForm from '../components/SearchForm.jsx';
import StoreTitle from '../../store/StoreTitle.jsx';

const SEARCH_SORTS = [RELEVANCE_SORT, ...SORT_OPTIONS];

function CategoryLinks({ categories }) {
  if (!categories.length) return null;
  return (
    <div>
      <h2 className="mb-3 text-xs font-semibold tracking-[0.18em] uppercase">Shop by category</h2>
      <ul className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
        {categories.map((c) => (
          <li key={c.slug}>
            <Link to={`/c/${c.slug}`} className="text-stone-700 hover:underline">
              {c.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * /search?q=… Server-side product search (GET /products?q=, text index) with the same filters
 * as the listing. Nothing is requested until there is a query.
 */
export default function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const params = parseListingParams(searchParams, { defaultSort: RELEVANCE_SORT.value });
  const tree = useGetCategoriesQuery();
  const brands = useGetBrandsQuery({ limit: PAGINATION.MAX_LIMIT });
  const productsQuery = useGetProductsQuery(params, { skip: !params.q });
  const topLevel = tree.data?.tree ?? [];
  const onChange = (changes) =>
    setSearchParams(new URLSearchParams(updateSearch(searchParams, changes)));
  const filtersActive =
    params.category ||
    params.brand ||
    params.minPrice !== undefined ||
    params.maxPrice !== undefined ||
    params.inStock;

  return (
    <Container className="space-y-10 py-10 lg:py-14">
      <StoreTitle title={params.q ? `“${params.q}” | Search` : 'Search'} />
      <header className="space-y-6 border-b border-stone-200 pb-8">
        <Breadcrumbs items={[{ label: 'Home', to: '/' }, { label: 'Search' }]} />
        <h1 className="font-display text-4xl text-stone-900 sm:text-5xl">
          {params.q ? (
            <>
              Results for <span className="italic">&ldquo;{params.q}&rdquo;</span>
            </>
          ) : (
            'Search'
          )}
        </h1>
        <SearchForm defaultValue={params.q ?? ''} size="lg" live className="max-w-2xl" />
      </header>

      {!params.q ? (
        <section className="space-y-8">
          <p className="text-stone-600">
            What are you looking for? Search by product name, a material or tag, or a SKU.
          </p>
          <CategoryLinks categories={topLevel} />
        </section>
      ) : (
        <ProductListing
          params={params}
          categories={flattenCategories(topLevel)}
          brands={brands.data?.items ?? []}
          categoryHref={(slug) =>
            `/search${updateSearch(searchParams, { category: slug ?? undefined })}`
          }
          sortOptions={SEARCH_SORTS}
          result={productsQuery}
          onChange={onChange}
          hrefForPage={(page) =>
            `/search${updateSearch(searchParams, { page: page > 1 ? page : undefined })}`
          }
          emptyState={
            <div className="space-y-8 py-10">
              <div className="space-y-2">
                <p className="font-display text-2xl">No results for &ldquo;{params.q}&rdquo;</p>
                <p className="text-sm text-stone-600">
                  {filtersActive
                    ? 'Try removing a filter, or search for something else.'
                    : 'Search matches whole words. Check the spelling, try a more general word, or browse a category.'}
                </p>
              </div>
              <CategoryLinks categories={topLevel} />
            </div>
          }
        />
      )}
    </Container>
  );
}
