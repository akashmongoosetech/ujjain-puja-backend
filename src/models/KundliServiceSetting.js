import mongoose from 'mongoose';

export const DEFAULT_KUNDLI_SETTINGS = {
  key: 'kundli_service',
  enabled: true,
  priceInr: 500,
  currency: 'INR',
  heroHeading: 'Get Your Personalized Janam Kundli',
  heroSubheading: 'Traditional Vedic Birth-Chart Preparation from Ujjain',
  heroDescription:
    'Share your exact birth date, time, and birthplace to request a thoughtfully prepared Janam Kundli rooted in classical Jyotish tradition. Pay securely online and track your request end to end.',
  ctaText: 'Create Your Kundli',
  expectedDeliveryMessage:
    'Our team reviews each Kundli request individually and will share the expected delivery timeline after confirming your birth details.',
  supportPhone: '+91 98260 00000',
  supportEmail: 'support@ujjayini-pooja.sosapient.in',
  serviceDescription:
    'Personalized Vedic Janam Kundli prepared from your birth date, exact birth time, and birthplace, including Lagna, Rashi, Nakshatra, and planetary placement details.',
};

const kundliServiceSettingSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'kundli_service',
    },
    enabled: {
      type: Boolean,
      default: true,
    },
    priceInr: {
      type: Number,
      required: true,
      default: 500,
      min: 1,
      max: 100000,
    },
    currency: {
      type: String,
      enum: ['INR'],
      default: 'INR',
    },
    heroHeading: {
      type: String,
      trim: true,
      maxlength: 140,
      default: DEFAULT_KUNDLI_SETTINGS.heroHeading,
    },
    heroSubheading: {
      type: String,
      trim: true,
      maxlength: 180,
      default: DEFAULT_KUNDLI_SETTINGS.heroSubheading,
    },
    heroDescription: {
      type: String,
      trim: true,
      maxlength: 600,
      default: DEFAULT_KUNDLI_SETTINGS.heroDescription,
    },
    ctaText: {
      type: String,
      trim: true,
      maxlength: 60,
      default: DEFAULT_KUNDLI_SETTINGS.ctaText,
    },
    expectedDeliveryMessage: {
      type: String,
      trim: true,
      maxlength: 500,
      default: DEFAULT_KUNDLI_SETTINGS.expectedDeliveryMessage,
    },
    supportPhone: {
      type: String,
      trim: true,
      maxlength: 40,
      default: DEFAULT_KUNDLI_SETTINGS.supportPhone,
    },
    supportEmail: {
      type: String,
      trim: true,
      maxlength: 120,
      default: DEFAULT_KUNDLI_SETTINGS.supportEmail,
    },
    serviceDescription: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: DEFAULT_KUNDLI_SETTINGS.serviceDescription,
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
        return ret;
      },
    },
  }
);

export const KundliServiceSetting = mongoose.model(
  'KundliServiceSetting',
  kundliServiceSettingSchema
);

export async function getOrCreateKundliSettings() {
  let doc = await KundliServiceSetting.findOne({ key: 'kundli_service' });
  if (!doc) {
    doc = await KundliServiceSetting.create(DEFAULT_KUNDLI_SETTINGS);
  }
  return doc;
}
