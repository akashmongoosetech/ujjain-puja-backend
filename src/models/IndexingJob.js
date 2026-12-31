import mongoose from 'mongoose';

const indexingJobSchema = new mongoose.Schema(
  {
    jobType: {
      type: String,
      enum: [
        'SYNC_URL',
        'SYNC_ALL',
        'REGENERATE_SITEMAP',
        'SYNC_LLMS',
        'SUBMIT_SITEMAP',
        'SUBMIT_URL_BING',
        'INSPECT_URL_GSC',
        'RUN_AUDIT',
        'REFRESH_AEO_GEO',
      ],
      required: true,
      index: true,
    },
    dedupeKey: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    payload: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    status: {
      type: String,
      enum: ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED'],
      default: 'PENDING',
      index: true,
    },
    priority: { type: Number, default: 5, min: 1, max: 10 },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 3 },
    runAfter: { type: Date, default: Date.now, index: true },
    lockedAt: { type: Date, default: null },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    lastError: { type: String, default: '', maxlength: 1500 },
    resultSummary: { type: String, default: '', maxlength: 1000 },
    initiatedBy: {
      type: String,
      enum: ['ADMIN', 'AUTOMATIC', 'BUILD_SYNC'],
      default: 'AUTOMATIC',
    },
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

indexingJobSchema.index({ status: 1, runAfter: 1, priority: -1 });

export const IndexingJob = mongoose.model('IndexingJob', indexingJobSchema);
