import mongoose from 'mongoose';

const auditIssueSchema = new mongoose.Schema(
  {
    url: { type: String, required: true, trim: true },
    path: { type: String, required: true, trim: true },
    code: { type: String, required: true, trim: true },
    severity: {
      type: String,
      enum: ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'],
      required: true,
    },
    message: { type: String, required: true, trim: true },
    suggestedFix: { type: String, trim: true, default: '' },
    status: {
      type: String,
      enum: ['OPEN', 'RESOLVED'],
      default: 'OPEN',
    },
  },
  { _id: false }
);

const seoAuditSchema = new mongoose.Schema(
  {
    scope: {
      type: String,
      enum: ['FULL', 'SINGLE', 'SELECTED'],
      default: 'FULL',
    },
    targetPaths: { type: [String], default: [] },
    summary: {
      urlsChecked: { type: Number, default: 0 },
      criticalCount: { type: Number, default: 0 },
      highCount: { type: Number, default: 0 },
      mediumCount: { type: Number, default: 0 },
      lowCount: { type: Number, default: 0 },
      duplicateTitlesCount: { type: Number, default: 0 },
      duplicateDescriptionsCount: { type: Number, default: 0 },
      missingCanonicalsCount: { type: Number, default: 0 },
      missingAltTextCount: { type: Number, default: 0 },
      missingSchemaCount: { type: Number, default: 0 },
    },
    issues: { type: [auditIssueSchema], default: [] },
    initiatedBy: {
      type: String,
      enum: ['ADMIN', 'AUTOMATIC', 'BUILD_SYNC'],
      default: 'ADMIN',
    },
    adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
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

seoAuditSchema.index({ createdAt: -1 });

export const SeoAudit = mongoose.model('SeoAudit', seoAuditSchema);
