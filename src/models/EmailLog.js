import mongoose from 'mongoose';

const EmailLogSchema = new mongoose.Schema(
  {
    eventType: { type: String, default: 'general', index: true },
    recipient: { type: String, required: true, index: true },
    subject: { type: String, default: '' },
    provider: { type: String, default: 'brevo' },
    messageId: { type: String, default: null },
    status: {
      type: String,
      enum: ['queued', 'accepted_by_provider', 'delivered', 'failed'],
      default: 'queued',
      index: true,
    },
    errorSummary: { type: String, default: '' },
  },
  { timestamps: true }
);

export const EmailLog = mongoose.model('EmailLog', EmailLogSchema);
