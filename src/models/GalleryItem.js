import mongoose from 'mongoose';

const galleryItemSeoSchema = new mongoose.Schema(
  {
    metaTitle: { type: String, trim: true, default: '', maxlength: 160 },
    metaDescription: { type: String, trim: true, default: '', maxlength: 320 },
    canonicalUrl: { type: String, trim: true, default: '', maxlength: 500 },
    ogTitle: { type: String, trim: true, default: '', maxlength: 160 },
    ogDescription: { type: String, trim: true, default: '', maxlength: 320 },
    ogImageUrl: { type: String, trim: true, default: '', maxlength: 1000 },
    twitterTitle: { type: String, trim: true, default: '', maxlength: 160 },
    twitterDescription: { type: String, trim: true, default: '', maxlength: 320 },
    twitterImageUrl: { type: String, trim: true, default: '', maxlength: 1000 },
    focusKeyword: { type: String, trim: true, default: '', maxlength: 120 },
    secondaryKeywords: { type: [String], default: [] },
    schemaType: { type: String, trim: true, default: 'ImageObject', maxlength: 40 },
    noIndex: { type: Boolean, default: false },
    noFollow: { type: Boolean, default: false },
  },
  { _id: false }
);

const galleryItemSchema = new mongoose.Schema(
  {
    mediaType: {
      type: String,
      enum: ['IMAGE', 'VIDEO'],
      required: [true, 'Media type is required.'],
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Title is required.'],
      trim: true,
      maxlength: 180,
    },
    url: {
      type: String,
      required: [true, 'Media URL is required.'],
      trim: true,
      maxlength: 1500,
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: 1200,
    },
    altText: {
      type: String,
      trim: true,
      default: '',
      maxlength: 260,
    },
    thumbnailUrl: {
      type: String,
      trim: true,
      default: '',
      maxlength: 1500,
    },
    videoProvider: {
      type: String,
      enum: ['YOUTUBE', 'VIMEO', 'DIRECT', null],
      default: null,
    },
    embedUrl: {
      type: String,
      trim: true,
      default: '',
      maxlength: 1500,
    },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'GalleryCategory',
      required: [true, 'Gallery category is required.'],
      index: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    isFeatured: {
      type: Boolean,
      default: false,
      index: true,
    },
    displayOrder: {
      type: Number,
      default: 0,
      index: true,
    },
    seo: { type: galleryItemSeoSchema, default: () => ({}) },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      default: null,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        delete ret.__v;
        if (ret.category && typeof ret.category === 'object' && ret.category._id) {
          ret.category = {
            id: ret.category._id.toString(),
            name: ret.category.name,
            slug: ret.category.slug,
            isActive: Boolean(ret.category.isActive),
          };
        }
        return ret;
      },
    },
  }
);

galleryItemSchema.index({ isActive: 1, displayOrder: 1, createdAt: -1 });
galleryItemSchema.index({ category: 1, isActive: 1, displayOrder: 1 });
galleryItemSchema.index({ mediaType: 1, isActive: 1, displayOrder: 1 });
galleryItemSchema.index({ isFeatured: 1, isActive: 1, displayOrder: 1 });

export const GalleryItem = mongoose.model('GalleryItem', galleryItemSchema);
