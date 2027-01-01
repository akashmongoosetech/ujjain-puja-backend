import mongoose from 'mongoose';

const faqEntrySchema = new mongoose.Schema(
  {
    question: { type: String, required: true, trim: true, maxlength: 300 },
    answer: { type: String, required: true, trim: true, maxlength: 2000 },
    category: { type: String, default: 'General', trim: true },
  },
  { _id: false }
);

const chatbotSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'default',
    },
    enabled: { type: Boolean, default: true },
    assistantName: { type: String, default: 'Poojan Assistant', trim: true, maxlength: 80 },
    welcomeMessage: {
      type: String,
      default:
        'Namaste! Jai Shri Mahakal. Ask me anything in Hindi, English, or Hinglish about our Ujjain pujas, categories, pricing, online/offline booking, or Vedic pandits.',
      trim: true,
      maxlength: 600,
    },
    fallbackMessage: {
      type: String,
      default:
        "I'm sorry, I couldn't find the exact information you're looking for. You can contact our team directly or submit your query below. Our team will assist you.",
      trim: true,
      maxlength: 600,
    },
    contactNumber: { type: String, default: '+91-9685533878', trim: true, maxlength: 30 },
    whatsappNumber: { type: String, default: '+91-9685533878', trim: true, maxlength: 30 },
    supportEmail: { type: String, default: 'admin@sosapient.in', trim: true, lowercase: true, maxlength: 160 },
    suggestedQuestions: {
      type: [String],
      default: [
        'कौन-कौन सी पूजा उपलब्ध हैं?',
        'What is the price of Mangal Dosh Puja?',
        'How can I book a puja?',
        'Which languages do your Pandits speak?',
      ],
    },
    businessInfo: {
      type: String,
      default:
        'Ujjain Puja connects devotees across India and abroad with experienced Vedic pandits in Ujjain, Madhya Pradesh for both Online (remote live video sankalp) and Offline (in-person temple pavilion/ghat) rituals. Booking steps: sign in or register, choose a puja, select Online or Offline mode, pick a package tier, select date and time slot, enter sankalp/gotra details, and submit your booking request. Contact: +91-9685533878, admin@sosapient.in, Anand Nagar, Vasant Vihar, Ujjain, MP 456010',
      trim: true,
      maxlength: 4000,
    },
    publicFaqs: {
      type: [faqEntrySchema],
      default: [],
    },
    allowGeneralKnowledge: { type: Boolean, default: false },
    minRelevanceScore: { type: Number, default: 0.58, min: 0.1, max: 0.95 },
    maxContextDocs: { type: Number, default: 6, min: 1, max: 12 },
    maxHistoryMessages: { type: Number, default: 8, min: 2, max: 20 },
    maxContextTokens: { type: Number, default: 4000, min: 1000, max: 8000 },
    summaryTriggerRatio: { type: Number, default: 0.75, min: 0.5, max: 0.9 },
    summaryMaxTokens: { type: Number, default: 800, min: 200, max: 2000 },
    syncMeta: {
      lastFullSyncAt: { type: Date, default: null },
      lastSyncStatus: {
        type: String,
        enum: ['IDLE', 'RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED'],
        default: 'IDLE',
      },
      lastSyncSummary: { type: String, default: '' },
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

export const ChatbotSettings = mongoose.model('ChatbotSettings', chatbotSettingsSchema);
