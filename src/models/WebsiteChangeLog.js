import mongoose from 'mongoose';

const websiteChangeLogSchema = new mongoose.Schema(
  {
    entityType: {
      type: String,
      enum: ['BLOG', 'PUJA', 'CATEGORY', 'GALLERY', 'TESTIMONIAL', 'HOMEPAGE', 'KUNDLI_SETTING', 'SEO_SETTING', 'FRONTEND_BUILD'],
      required: true,
      index: true,
    },
    entityId: { type: String, trim: true, default: '' },
    eventType: {
      type: String,
      enum: ['CREATED', 'UPDATED', 'PUBLISHED', 'UNPUBLISHED', 'DELETED', 'SLUG_CHANGED', 'DEPLOY_SYNC'],
      required: true,
    },
    affectedPath: { type: String, trim: true, default: '' },
    summary: { type: String, trim: true, default: '', maxlength: 500 },
    autoSyncQueued: { type: Boolean, default: false },
    adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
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

websiteChangeLogSchema.index({ createdAt: -1 });

export const WebsiteChangeLog = mongoose.model('WebsiteChangeLog', websiteChangeLogSchema);
