/** Pagination `meta` for list responses (docs/API_DOCUMENTATION.md §1). */
export const paginationMeta = ({ page, limit, total }) => ({
  page,
  limit,
  total,
  totalPages: Math.ceil(total / limit),
  hasNextPage: page * limit < total,
});
