import mongoose from 'mongoose';

const chatKnowledgeSchema = new mongoose.Schema(
  {
    sourceType: {
      type: String,
      enum: ['PUJA', 'CATEGORY', 'PANDIT', 'FAQ', 'SETTING', 'POLICY'],
      required: true,
      index: true,
    },
    sourceId: {
      type: String,
      required: true,
      index: true,
    },
    // Tracks the source document's updatedAt so stale or deleted entries are never returned
    sourceUpdatedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    // SHA-256 hash of normalized content so unchanged records are never re-embedded
    contentHash: {
      type: String,
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    slug: {
      type: String,
      default: '',
      trim: true,
    },
    href: {
      type: String,
      default: '',
      trim: true,
    },
    content: {
      type: String,
      required: true,
      maxlength: 12000,
    },
    embedding: {
      type: [Number],
      default: [],
    },
    embeddingModel: {
      type: String,
      default: '',
      index: true,
    },
    embeddingDimensions: {
      type: Number,
      default: 0,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    syncStatus: {
      type: String,
      enum: ['INDEXED', 'PENDING', 'FAILED'],
      default: 'PENDING',
      index: true,
    },
    syncError: {
      type: String,
      default: '',
    },
    lastIndexedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        delete ret.embedding; // Never ship raw embedding vectors to API clients
        delete ret.__v;
        return ret;
      },
    },
  }
);

chatKnowledgeSchema.index({ sourceType: 1, sourceId: 1 }, { unique: true });

export const ChatKnowledge = mongoose.model('ChatKnowledge', chatKnowledgeSchema);
