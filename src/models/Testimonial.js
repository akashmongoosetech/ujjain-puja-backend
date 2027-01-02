import mongoose from 'mongoose';
import { TESTIMONIAL_STATUSES } from '../services/homepageRules.js';

const testimonialSeoSchema = new mongoose.Schema(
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
    schemaType: { type: String, trim: true, default: 'Review', maxlength: 40 },
    noIndex: { type: Boolean, default: false },
    noFollow: { type: Boolean, default: false },
  },
  { _id: false }
);

const testimonialSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required.'],
      trim: true,
      maxlength: 100,
    },
    slug: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 120,
      match: [/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug may contain only lowercase letters, numbers, and hyphens.'],
      index: true,
    },
    city: {
      type: String,
      trim: true,
      default: '',
      maxlength: 80,
    },
    state: {
      type: String,
      trim: true,
      default: '',
      maxlength: 80,
    },
    serviceUsed: {
      type: String,
      trim: true,
      default: '',
      maxlength: 120,
    },
    rating: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
      default: 5,
    },
    content: {
      type: String,
      required: [true, 'Feedback content is required.'],
      trim: true,
      minlength: 15,
      maxlength: 1000,
    },
    profileImageUrl: {
      type: String,
      trim: true,
      default: '',
      maxlength: 1000,
    },
    // Private fields — never included in public API responses
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
      maxlength: 160,
      select: false,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      select: false,
    },
    adminNote: {
      type: String,
      trim: true,
      default: '',
      maxlength: 500,
      select: false,
    },
    status: {
      type: String,
      enum: TESTIMONIAL_STATUSES,
      default: 'PENDING',
      index: true,
    },
    isFeatured: {
      type: Boolean,
      default: false,
      index: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    displayOrder: {
      type: Number,
      default: 0,
    },
    publishedAt: {
      type: Date,
      default: null,
      index: true,
    },
    moderatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      default: null,
      select: false,
    },
    seo: { type: testimonialSeoSchema, default: () => ({}) },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        delete ret.__v;
        return ret;
      },
    },
  }
);

testimonialSchema.index({ status: 1, isFeatured: -1, displayOrder: 1, publishedAt: -1 });

export const Testimonial = mongoose.model('Testimonial', testimonialSchema);
