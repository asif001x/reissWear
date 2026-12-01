import { CATALOGUE_STATUSES } from '@shop/shared/constants/catalogue';
import { blank, numberOrUndefined } from '../forms.js';

export const brandFormValues = (brand) => ({
  name: brand?.name ?? '',
  slug: brand?.slug ?? '',
  description: brand?.description ?? '',
  website: brand?.website ?? '',
  logo: brand?.logo ?? null,
  status: brand?.status ?? CATALOGUE_STATUSES.ACTIVE,
  sortOrder: brand ? String(brand.sortOrder) : '',
  seo: { title: brand?.seo?.title ?? '', description: brand?.seo?.description ?? '' },
});

/** Form values → POST/PATCH body (validated with the shared `brandCreateBody`). */
export const toBrandBody = (values) => ({
  name: values.name,
  slug: blank(values.slug),
  description: values.description ?? '',
  // '' clears the website (the schema turns it into null).
  website: values.website?.trim() ?? '',
  logoId: values.logo?.mediaId ?? null,
  status: values.status,
  sortOrder: numberOrUndefined(values.sortOrder),
  seo: { title: values.seo?.title ?? '', description: values.seo?.description ?? '' },
});

/** The API's stored values in body shape, for computing what changed. */
export const brandBodyOf = (brand) => ({
  ...toBrandBody(brandFormValues(brand)),
  website: brand.website,
});

export const BRAND_FIELDS = ['name', 'slug', 'description', 'website', 'logoId', 'sortOrder'];

export function brandDeleteBlocker(brand) {
  if (brand.productCount > 0) {
    const n = brand.productCount;
    return `${n} product${n === 1 ? '' : 's'} use this brand. Change their brand first.`;
  }
  return null;
}
