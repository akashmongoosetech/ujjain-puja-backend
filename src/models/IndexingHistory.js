import mongoose from 'mongoose';

const indexingHistorySchema = new mongoose.Schema(
  {
    actionType: {
      type: String,
      enum: [
        'SEO_SYNC',
        'SITEMAP_REGENERATE',
        'SITEMAP_SUBMIT',
        'LLMS_SYNC',
        'URL_SUBMIT',
        'URL_REINDEX',
        'URL_INSPECT',
        'AEO_GEO_REFRESH',
        'AUDIT_RUN',
        'BUILD_SYNC',
        'SLUG_REDIRECT',
        'STATUS_CHANGE',
      ],
      required: true,
      index: true,
    },
    affectedUrl: { type: String, trim: true, default: '', index: true },
    path: { type: String, trim: true, default: '' },
    provider: {
      type: String,
      enum: ['INTERNAL', 'GOOGLE_SEARCH_CONSOLE', 'BING_WEBMASTER'],
      default: 'INTERNAL',
      index: true,
    },
    operation: { type: String, trim: true, default: '' },
    internalStatus: {
      type: String,
      enum: ['SUCCESS', 'FAILED', 'PENDING', 'SKIPPED', 'UNSUPPORTED'],
      required: true,
      index: true,
    },
    externalStatus: {
      type: String,
      enum: ['NOT_APPLICABLE', 'NOT_CONNECTED', 'SUBMITTED', 'VERIFIED_INDEXED', 'NOT_INDEXED', 'REJECTED', 'UNSUPPORTED', 'ERROR'],
      default: 'NOT_APPLICABLE',
    },
    httpStatus: { type: Number, default: null },
    providerResponse: { type: String, default: '', maxlength: 2000 },
    errorMessage: { type: String, default: '', maxlength: 1500 },
    retryCount: { type: Number, default: 0 },
    initiatedBy: {
      type: String,
      enum: ['ADMIN', 'AUTOMATIC', 'BUILD_SYNC'],
      default: 'AUTOMATIC',
    },
    adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
    requestedAt: { type: Date, default: Date.now },
    completedAt: { type: Date, default: Date.now },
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

indexingHistorySchema.index({ createdAt: -1 });

export const IndexingHistory = mongoose.model('IndexingHistory', indexingHistorySchema);
