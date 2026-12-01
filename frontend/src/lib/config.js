// Public, build-time configuration (VITE_* only). Never read secrets here.
export const config = Object.freeze({
  apiUrl: import.meta.env.VITE_API_URL || '/api/v1',
  appName: import.meta.env.VITE_APP_NAME || 'Shop',
  // Image optimisation the host provides: 'vercel' (/_vercel/image, set up in vercel.json) or
  // null. The admin switch (/admin/settings → Images) only has an effect when this is set.
  imageOptimizer: import.meta.env.VITE_IMAGE_OPTIMIZER === 'vercel' ? 'vercel' : null,
});
