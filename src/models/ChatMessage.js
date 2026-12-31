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
      enum: ['atlas_vector_search', 'cosine_fallback', 'none'],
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
