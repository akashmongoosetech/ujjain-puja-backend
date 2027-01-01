import mongoose from 'mongoose';

const sourceReferenceSchema = new mongoose.Schema(
  {
    sourceType: {
      type: String,
      enum: ['PUJA', 'CATEGORY', 'PANDIT', 'FAQ', 'SETTING', 'POLICY'],
      required: true,
    },
    sourceId: { type: String, required: true },
    title: { type: String, required: true },
    slug: { type: String, default: '' },
    href: { type: String, default: '' },
    score: { type: Number, default: 0 },
    sourceUpdatedAt: { type: Date, default: null },
  },
  { _id: false }
);

const chatMessageSchema = new mongoose.Schema(
  {
    sessionId: {
      type: String,
      required: true,
      index: true,
    },
    sender: {
      type: String,
      enum: ['USER', 'ASSISTANT'],
      required: true,
    },
    content: {
      type: String,
      required: true,
      maxlength: 8000,
    },
    sources: {
      type: [sourceReferenceSchema],
      default: [],
    },
    confidence: {
      type: Number,
      default: null,
      min: 0,
      max: 1,
    },
    isFallback: {
      type: Boolean,
      default: false,
    },
    searchEngine: {
      type: String,
      enum: ['atlas_vector_search', 'cosine_fallback', 'none', 'intent_classifier'],
      default: 'none',
    },
    provider: {
      type: String,
      default: '',
    },
    model: {
      type: String,
      default: '',
    },
    intent: {
      type: String,
      enum: [
        'greeting',
        'farewell',
        'thanks',
        'general_conversation',
        'puja_information',
        'puja_pricing',
        'puja_categories',
        'booking_information',
        'online_offline_booking',
        'pandit_information',
        'payment_information',
        'donation_information',
        'booking_status',
        'payment_status',
        'website_navigation',
        'contact_request',
        'unknown',
      ],
      default: 'unknown',
    },
    requiresHumanSupport: {
      type: Boolean,
      default: false,
    },
    showContactForm: {
      type: Boolean,
      default: false,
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

chatMessageSchema.index({ sessionId: 1, createdAt: 1 });

export const ChatMessage = mongoose.model('ChatMessage', chatMessageSchema);
