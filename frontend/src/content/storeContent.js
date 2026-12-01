/**
 * Static storefront copy, kept out of components. The store name, description, logo, header
 * announcement, footer and the home banner (the built-in one, with its text, buttons and photo,
 * or the admin's image slider) are admin settings (GET /settings/public, features/store); the
 * home promo banner, newsletter sign-up and "why shop with us" strip are admin settings too. The
 * return window is still a placeholder.
 *
 * Never state delivery fees, free-delivery thresholds or delivery times here: they are the
 * admin's shipping methods (/admin/shipping) and are calculated by the server at checkout, so
 * any number in static copy could contradict what the customer is actually charged.
 */

/** Wide (16:10) Unsplash photo with a srcSet. Banner images move to the banners API later. */
function widePhoto(id, alt) {
  const url = (w) =>
    `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${w}&h=${Math.round(w * 0.625)}&q=75`;
  return {
    src: url(1600),
    srcSet: [800, 1200, 1600, 2000].map((w) => `${url(w)} ${w}w`).join(', '),
    alt,
  };
}

/**
 * The built-in banner's photo, used until an admin uploads one (/admin/settings → Home page
 * banner). Its text and buttons are admin settings too (defaults in @shop/shared).
 */
export const HERO_IMAGE = widePhoto(
  '1445205170230-053b83016050',
  'Garments in warm, neutral tones hanging in a boutique',
);

/**
 * The promo banner's photo, used until an admin uploads one (/admin/settings → Home page promo
 * banner). Its text, button and ON/OFF are admin settings too (defaults in @shop/shared).
 */
export const PROMO_IMAGE = widePhoto(
  '1616486338812-3dadae4b4ace',
  'A calm living room with a cream sofa and soft daylight',
);
