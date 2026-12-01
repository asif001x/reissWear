import { CATALOGUE_STATUSES } from '@shop/shared/constants/catalogue';
import { blank, numberOrUndefined } from '../forms.js';

/** Form values for a category (or a new one under `parentId`). */
export const categoryFormValues = (category, parentId = '') => ({
  name: category?.name ?? '',
  slug: category?.slug ?? '',
  description: category?.description ?? '',
  parentId: category ? (category.parent?.id ?? '') : parentId,
  image: category?.image ?? null,
  status: category?.status ?? CATALOGUE_STATUSES.ACTIVE,
  sortOrder: category ? String(category.sortOrder) : '',
  seo: { title: category?.seo?.title ?? '', description: category?.seo?.description ?? '' },
});

/** Form values → POST/PATCH body (validated with the shared `categoryCreateBody`). */
export const toCategoryBody = (values) => ({
  name: values.name,
  slug: blank(values.slug),
  description: values.description ?? '',
  parentId: values.parentId || null,
  imageId: values.image?.mediaId ?? null,
  status: values.status,
  sortOrder: numberOrUndefined(values.sortOrder),
  seo: { title: values.seo?.title ?? '', description: values.seo?.description ?? '' },
});

/** Fields that can carry an API error (`details[].path` = "body.<field>"). */
export const CATEGORY_FIELDS = ['name', 'slug', 'description', 'parentId', 'imageId', 'sortOrder'];

/** Why the category cannot be deleted (mirrors the API; the API decides). */
export function categoryDeleteBlocker(category) {
  if (category.childCount > 0) {
    return 'This category has subcategories. Move or delete them first.';
  }
  if (category.productCount > 0) {
    const n = category.productCount;
    return `${n} product${n === 1 ? '' : 's'} use this category. Move them to another category first.`;
  }
  return null;
}
