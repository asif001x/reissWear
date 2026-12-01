import mongoose from 'mongoose';

/**
 * Embedded reference to an uploaded image (category image, brand logo): the media id plus a
 * copy of what the storefront needs to render it without a join.
 */
export const imageRefSchema = new mongoose.Schema(
  {
    media: { type: mongoose.Schema.Types.ObjectId, ref: 'Media', required: true },
    url: { type: String, required: true, maxlength: 500 },
    width: { type: Number, default: null },
    height: { type: Number, default: null },
  },
  { _id: false },
);

/** SEO fields shared by categories, brands and products. */
export const seoSchema = new mongoose.Schema(
  {
    title: { type: String, trim: true, maxlength: 70, default: '' },
    description: { type: String, trim: true, maxlength: 160, default: '' },
  },
  { _id: false },
);
