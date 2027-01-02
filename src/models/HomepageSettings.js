import mongoose from 'mongoose';
import {
  ALLOWED_BLOG_MODES,
  ALLOWED_ICON_KEYS,
  ALLOWED_SERVICE_KEYS,
  ALLOWED_TESTIMONIAL_STYLES,
  DEFAULT_HOMEPAGE_SETTINGS,
} from '../services/homepageRules.js';

const homepageSeoSchema = new mongoose.Schema(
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
    schemaType: { type: String, trim: true, default: 'WebSite', maxlength: 40 },
    noIndex: { type: Boolean, default: false },
    noFollow: { type: Boolean, default: false },
  },
  { _id: false }
);

const whyChooseItemSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true, maxlength: 60 },
    icon: {
      type: String,
      enum: ALLOWED_ICON_KEYS,
      default: 'shield-check',
    },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, required: true, trim: true, maxlength: 320 },
    order: { type: Number, default: 1, min: 1, max: 99 },
  },
  { _id: false }
);

const howItWorksStepSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true, maxlength: 60 },
    stepNumber: { type: Number, required: true, min: 1, max: 12 },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, required: true, trim: true, maxlength: 360 },
    order: { type: Number, default: 1, min: 1, max: 99 },
  },
  { _id: false }
);

const homepageSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'homepage',
    },
    hero: {
      enabled: { type: Boolean, default: true },
      eyebrow: { type: String, trim: true, maxlength: 100, default: DEFAULT_HOMEPAGE_SETTINGS.hero.eyebrow },
      heading: { type: String, trim: true, maxlength: 160, default: DEFAULT_HOMEPAGE_SETTINGS.hero.heading },
      subheading: { type: String, trim: true, maxlength: 180, default: DEFAULT_HOMEPAGE_SETTINGS.hero.subheading },
      description: { type: String, trim: true, maxlength: 500, default: DEFAULT_HOMEPAGE_SETTINGS.hero.description },
      backgroundImage: {
        type: String,
        trim: true,
        maxlength: 1000,
        default: DEFAULT_HOMEPAGE_SETTINGS.hero.backgroundImage,
      },
      primaryCtaText: { type: String, trim: true, maxlength: 60, default: DEFAULT_HOMEPAGE_SETTINGS.hero.primaryCtaText },
      primaryCtaLink: { type: String, trim: true, maxlength: 300, default: DEFAULT_HOMEPAGE_SETTINGS.hero.primaryCtaLink },
      secondaryCtaText: { type: String, trim: true, maxlength: 60, default: DEFAULT_HOMEPAGE_SETTINGS.hero.secondaryCtaText },
      secondaryCtaLink: { type: String, trim: true, maxlength: 300, default: DEFAULT_HOMEPAGE_SETTINGS.hero.secondaryCtaLink },
    },
    featuredServices: {
      enabled: { type: Boolean, default: true },
      heading: { type: String, trim: true, maxlength: 120, default: DEFAULT_HOMEPAGE_SETTINGS.featuredServices.heading },
      description: {
        type: String,
        trim: true,
        maxlength: 320,
        default: DEFAULT_HOMEPAGE_SETTINGS.featuredServices.description,
      },
      maxItems: { type: Number, min: 1, max: 8, default: 4 },
      selectedItems: { type: [String], default: [] },
    },
    services: {
      enabled: { type: Boolean, default: true },
      heading: { type: String, trim: true, maxlength: 120, default: DEFAULT_HOMEPAGE_SETTINGS.services.heading },
      description: { type: String, trim: true, maxlength: 360, default: DEFAULT_HOMEPAGE_SETTINGS.services.description },
      pujaLimit: { type: Number, min: 1, max: 8, default: 4 },
      showKundli: { type: Boolean, default: true },
      showLocalTaxi: { type: Boolean, default: true },
      showLongDistanceCab: { type: Boolean, default: true },
      displayOrder: {
        type: [String],
        default: ALLOWED_SERVICE_KEYS,
      },
    },
    blogs: {
      enabled: { type: Boolean, default: true },
      heading: { type: String, trim: true, maxlength: 120, default: DEFAULT_HOMEPAGE_SETTINGS.blogs.heading },
      description: { type: String, trim: true, maxlength: 320, default: DEFAULT_HOMEPAGE_SETTINGS.blogs.description },
      count: { type: Number, min: 1, max: 6, default: 3 },
      mode: { type: String, enum: ALLOWED_BLOG_MODES, default: 'LATEST' },
    },
    testimonials: {
      enabled: { type: Boolean, default: true },
      heading: { type: String, trim: true, maxlength: 120, default: DEFAULT_HOMEPAGE_SETTINGS.testimonials.heading },
      description: {
        type: String,
        trim: true,
        maxlength: 320,
        default: DEFAULT_HOMEPAGE_SETTINGS.testimonials.description,
      },
      count: { type: Number, min: 1, max: 12, default: 6 },
      displayStyle: { type: String, enum: ALLOWED_TESTIMONIAL_STYLES, default: 'CAROUSEL' },
    },
    whyChooseUs: {
      enabled: { type: Boolean, default: true },
      heading: { type: String, trim: true, maxlength: 120, default: DEFAULT_HOMEPAGE_SETTINGS.whyChooseUs.heading },
      description: {
        type: String,
        trim: true,
        maxlength: 320,
        default: DEFAULT_HOMEPAGE_SETTINGS.whyChooseUs.description,
      },
      items: { type: [whyChooseItemSchema], default: () => DEFAULT_HOMEPAGE_SETTINGS.whyChooseUs.items },
    },
    howItWorks: {
      enabled: { type: Boolean, default: true },
      heading: { type: String, trim: true, maxlength: 120, default: DEFAULT_HOMEPAGE_SETTINGS.howItWorks.heading },
      description: {
        type: String,
        trim: true,
        maxlength: 320,
        default: DEFAULT_HOMEPAGE_SETTINGS.howItWorks.description,
      },
      steps: { type: [howItWorksStepSchema], default: () => DEFAULT_HOMEPAGE_SETTINGS.howItWorks.steps },
    },
    seo: { type: homepageSeoSchema, default: () => ({}) },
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
        return ret;
      },
    },
  }
);

export const HomepageSettings = mongoose.model('HomepageSettings', homepageSettingsSchema);
