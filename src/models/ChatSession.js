import mongoose from 'mongoose';

const chatSessionSchema = new mongoose.Schema(
  {
    sessionId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    ownerUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    // SHA-256 hash of anonymous browser session secret for strict session isolation
    ownerTokenHash: {
      type: String,
      required: true,
      select: false,
    },
    // Optional Gemini Interactions API session chain ID (server-owned, never trusted from client)
    lastInteractionId: {
      type: String,
      default: '',
      select: false,
    },
    lastTopicSlug: {
      type: String,
      default: '',
      trim: true,
    },
    languageHint: {
      type: String,
      enum: ['en', 'hi', 'hinglish', 'auto'],
      default: 'auto',
    },
    metadata: {
      userAgent: { type: String, default: '' },
      entryPath: { type: String, default: '/' },
    },
    messageCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastActivityAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        delete ret.ownerTokenHash;
        delete ret.lastInteractionId;
        delete ret.__v;
        return ret;
      },
    },
  }
);

export const ChatSession = mongoose.model('ChatSession', chatSessionSchema);
