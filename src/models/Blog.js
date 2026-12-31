import mongoose from 'mongoose';

const blogSectionSchema = new mongoose.Schema(
  {
    heading: {
      type: String,
      required: [true, 'Section heading is required.'],
      trim: true,
      maxlength: 220,
    },
    content: {
      type: String,
      default: '',
    },
    imageUrl: {
      type: String,
      trim: true,
      default: '',
    },
    imageAltText: {
      type: String,
      trim: true,
      default: '',
      maxlength: 240,
    },
  },
  { _id: true }
);

const blogSeoSchema = new mongoose.Schema(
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
    keywords: { type: [String], default: [] },
  },
  { _id: false }
);

const blogSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Blog title is required.'],
      trim: true,
      maxlength: 220,
    },
    slug: {
      type: String,
      required: [true, 'Blog slug is required.'],
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: 240,
      match: [/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug may contain only lowercase letters, numbers, and hyphens.'],
    },
    excerpt: {
      type: String,
      trim: true,
      default: '',
      maxlength: 600,
    },
    content: {
      type: String,
      default: '',
    },
    sections: {
      type: [blogSectionSchema],
      default: [],
    },
    featuredImage: {
      type: String,
      trim: true,
      default: '',
      maxlength: 1000,
    },
    featuredImageAltText: {
      type: String,
      trim: true,
      default: '',
      maxlength: 240,
    },
    tags: {
      type: [String],
      default: [],
    },
    category: {
      type: String,
      trim: true,
      default: 'Vedic Knowledge',
      maxlength: 100,
    },
    author: {
      type: String,
      trim: true,
      default: 'Ujjain Puja Editorial',
      maxlength: 120,
    },
    isFeatured: {
      type: Boolean,
      default: false,
      index: true,
    },
    status: {
      type: String,
      enum: ['DRAFT', 'PUBLISHED', 'UNPUBLISHED'],
      default: 'DRAFT',
      index: true,
    },
    seo: {
      type: blogSeoSchema,
      default: () => ({}),
    },
    publishedAt: {
      type: Date,
      default: null,
      index: true,
    },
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
        if (Array.isArray(ret.sections)) {
          ret.sections = ret.sections.map((s) => ({
            id: s._id ? s._id.toString() : undefined,
            heading: s.heading || '',
            content: s.content || '',
            imageUrl: s.imageUrl || '',
            imageAltText: s.imageAltText || '',
          }));
        }
        return ret;
      },
    },
  }
);

blogSchema.index({ status: 1, publishedAt: -1 });
blogSchema.index({ isFeatured: 1, status: 1, publishedAt: -1 });
blogSchema.index({ tags: 1 });
blogSchema.index({ title: 'text', excerpt: 'text', tags: 'text' });

export const Blog = mongoose.model('Blog', blogSchema);
