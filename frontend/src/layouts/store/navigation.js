/**
 * Storefront navigation built from the public category tree (GET /categories/tree), so new
 * categories from the admin appear automatically. Fixed entries stay here, not in the header.
 */
export const NEW_ARRIVALS_LINK = { label: 'New in', to: '/products?sort=newest' };

/** How many top-level categories fit in the desktop header. */
export const HEADER_CATEGORY_LINKS = 5;
export const SHOP_ALL_LINK = { label: 'Shop all', to: '/products' };

export const categoryLink = (category) => ({ label: category.name, to: `/c/${category.slug}` });

/** Desktop header: the first top-level categories (admin order), to keep the bar short. */
export const headerLinks = (topLevel) => [
  NEW_ARRIVALS_LINK,
  ...topLevel.slice(0, HEADER_CATEGORY_LINKS).map(categoryLink),
  SHOP_ALL_LINK,
];

/** Mobile menu and footer: every top-level category (subcategories are on category pages). */
export const allCategoryLinks = (topLevel) => topLevel.map(categoryLink);
