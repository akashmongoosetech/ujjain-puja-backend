import mongoose from 'mongoose';

const packageSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    subtitle: { type: String, default: '' },
    price: { type: Number, required: true, min: 0 },
    pandits: { type: String, default: '1 Vedic Pandit' },
    duration: { type: String, default: '2 Hours' },
    samagriIncluded: { type: Boolean, default: true },
    includes: { type: [String], default: [] },
    recommended: { type: Boolean, default: false },
  },
  { _id: false }
);

const modeConfigSchema = new mongoose.Schema(
  {
    onlineEnabled: { type: Boolean, default: true },
    offlineEnabled: { type: Boolean, default: true },
    onlinePrice: { type: Number, required: true, min: 0 },
    offlinePrice: { type: Number, required: true, min: 0 },
    onlineCapacity: { type: Number, default: 15, min: 1 },
    offlineCapacity: { type: Number, default: 6, min: 1 },
    offlineLocation: { type: String, default: 'Ujjain Temple Pavilion' },
    onlineInstructions: { type: String, default: '' },
    availableTimeSlots: {
      type: [String],
      enum: ['Morning', 'Afternoon', 'Evening'],
      default: ['Morning', 'Afternoon', 'Evening'],
    },
  },
  { _id: false }
);

const pujaSeoSchema = new mongoose.Schema(
  {
    metaTitle: { type: String, trim: true, default: '', maxlength: 160 },
    metaDescription: { type: String, trim: true, default: '', maxlength: 320 },
    focusKeyword: { type: String, trim: true, default: '', maxlength: 120 },
    secondaryKeywords: { type: [String], default: [] },
    canonicalUrl: { type: String, trim: true, default: '', maxlength: 500 },
    ogTitle: { type: String, trim: true, default: '', maxlength: 160 },
    ogDescription: { type: String, trim: true, default: '', maxlength: 320 },
    ogImageUrl: { type: String, trim: true, default: '', maxlength: 1000 },
    twitterTitle: { type: String, trim: true, default: '', maxlength: 160 },
    twitterDescription: { type: String, trim: true, default: '', maxlength: 320 },
    twitterImageUrl: { type: String, trim: true, default: '', maxlength: 1000 },
    schemaType: { type: String, trim: true, default: 'Service', maxlength: 40 },
    noIndex: { type: Boolean, default: false },
    noFollow: { type: Boolean, default: false },
  },
  { _id: false }
);

const pujaSchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: [true, 'Puja slug is required.'],
      unique: true,
      trim: true,
      lowercase: true,
      match: [/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must contain lowercase letters, numbers, and hyphens only.'],
    },
    name: {
      type: String,
      required: [true, 'Puja name is required.'],
      trim: true,
      maxlength: 140,
    },
    sanskritName: { type: String, trim: true, default: '' },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      required: [true, 'Category reference is required.'],
      index: true,
    },
    category: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      index: true,
    },
    shortDescription: { type: String, required: true, trim: true },
    intro: { type: String, default: '' },
    image: { type: String, default: '' },
    imageAlt: { type: String, default: '' },
    startingPrice: { type: Number, required: true, min: 0, index: true },
    duration: { type: String, default: '2–3 Hours' },
    popularity: { type: Number, default: 75, min: 0, max: 100, index: true },
    featured: { type: Boolean, default: false, index: true },
    location: { type: String, default: 'Ujjain Temple Pavilion' },
    recommendedDays: { type: String, default: 'All auspicious days' },
    muhuratNote: { type: String, default: '' },
    about: { type: [String], default: [] },
    significance: { type: String, default: '' },
    whyPerformed: { type: [String], default: [] },
    whoShouldConsider: { type: [String], default: [] },
    traditionalBenefits: { type: [String], default: [] },
    vidhiSteps: {
      type: [{ title: String, detail: String }],
      default: [],
      _id: false,
    },
    samagri: { type: [String], default: [] },
    includedInBooking: { type: [String], default: [] },
    packages: { type: [packageSchema], default: [] },
    faqs: {
      type: [{ question: String, answer: String }],
      default: [],
      _id: false,
    },
    reviews: {
      type: [{ id: String, name: String, city: String, rating: Number, comment: String, date: String }],
      default: [],
      _id: false,
    },
    relatedSlugs: { type: [String], default: [] },
    modeConfig: { type: modeConfigSchema, required: true },
    seo: { type: pujaSeoSchema, default: () => ({}) },
    isActive: { type: Boolean, default: true, index: true },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        if (ret.categoryId && typeof ret.categoryId === 'object' && ret.categoryId._id) {
          ret.categoryDetails = ret.categoryId;
          ret.categoryId = ret.categoryId._id.toString();
        } else if (ret.categoryId) {
          ret.categoryId = ret.categoryId.toString();
        }
        delete ret.__v;
        return ret;
      },
    },
  }
);

pujaSchema.index({ name: 'text', shortDescription: 'text', sanskritName: 'text' });

export const Puja = mongoose.model('Puja', pujaSchema);
