import mongoose from 'mongoose';
import { NEWSLETTER_SOURCES, NEWSLETTER_STATUSES } from '../services/newsletterRules.js';

const newsletterSubscriberSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: [true, 'Please enter your email address.'],
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    status: {
      type: String,
      enum: NEWSLETTER_STATUSES,
      default: 'ACTIVE',
      index: true,
    },
    subscribedAt: {
      type: Date,
      default: Date.now,
    },
    unsubscribedAt: {
      type: Date,
      default: null,
    },
    source: {
      type: String,
      enum: NEWSLETTER_SOURCES,
      default: 'FOOTER',
    },
    // Store only SHA-256 hash of random unsubscribe token; never expose raw token or _id publicly
    unsubscribeTokenHash: {
      type: String,
      select: false,
      index: true,
      sparse: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

newsletterSubscriberSchema.index({ email: 1 }, { unique: true, name: 'unique_subscriber_email' });
newsletterSubscriberSchema.index({ status: 1, subscribedAt: -1 });
newsletterSubscriberSchema.index({ createdAt: -1 });

export const NewsletterSubscriber =
  mongoose.models.NewsletterSubscriber ||
  mongoose.model('NewsletterSubscriber', newsletterSubscriberSchema);
