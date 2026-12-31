import mongoose from 'mongoose';

const websiteUrlSchema = new mongoose.Schema(
  {
    path: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 300,
    },
    url: {
      type: String,
      required: true,
      trim: true,
      maxlength: 600,
    },
    title: { type: String, trim: true, default: '', maxlength: 200 },
    metaTitle: { type: String, trim: true, default: '', maxlength: 200 },
    metaDescription: { type: String, trim: true, default: '', maxlength: 360 },
    canonicalUrl: { type: String, trim: true, default: '', maxlength: 600 },
    pageType: {
      type: String,
      enum: ['STATIC', 'PUJA', 'CATEGORY', 'BLOG', 'SERVICE', 'LEGAL'],
      default: 'STATIC',
      index: true,
    },
    sourceType: {
      type: String,
      enum: ['FRONTEND_ROUTE', 'MONGODB_PUJA', 'MONGODB_CATEGORY', 'MONGODB_BLOG', 'SYSTEM'],
      default: 'FRONTEND_ROUTE',
    },
    sourceId: { type: String, trim: true, default: '', index: true },
    slug: { type: String, trim: true, default: '' },
    contentStatus: {
      type: String,
      enum: ['PUBLISHED', 'DRAFT', 'UNPUBLISHED', 'DELETED'],
      default: 'PUBLISHED',
      index: true,
    },
    indexable: { type: Boolean, default: true, index: true },
    noIndex: { type: Boolean, default: false, index: true },
    noFollow: { type: Boolean, default: false },
    includeInSitemap: { type: Boolean, default: true, index: true },
    seoStatus: {
      type: String,
      enum: ['OPTIMAL', 'NEEDS_ATTENTION', 'MISSING_SEO', 'EXCLUDED'],
      default: 'NEEDS_ATTENTION',
      index: true,
    },
    seoIssues: { type: [String], default: [] },
    schemaTypes: { type: [String], default: [] },
    imageUrl: { type: String, trim: true, default: '' },
    imageAlt: { type: String, trim: true, default: '' },
    customSeoProtected: { type: Boolean, default: false },
    // Distinct external indexing state — NEVER conflate SUBMITTED with VERIFIED_INDEXED
    externalIndexingStatus: {
      type: String,
      enum: ['NOT_VERIFIED', 'SUBMITTED', 'PENDING', 'FAILED', 'INDEXED_VERIFIED', 'EXCLUDED'],
      default: 'NOT_VERIFIED',
      index: true,
    },
    lastIndexingProvider: { type: String, trim: true, default: '' },
    lastIndexingResponse: { type: String, trim: true, default: '', maxlength: 1000 },
    aeoScore: { type: Number, default: 0, min: 0, max: 100 },
    aeoRecommendations: { type: [String], default: [] },
    geoScore: { type: Number, default: 0, min: 0, max: 100 },
    geoServiceAreas: { type: [String], default: [] },
    geoRecommendations: { type: [String], default: [] },
    lastModifiedAt: { type: Date, default: null },
    lastSyncedAt: { type: Date, default: null },
    lastSubmittedAt: { type: Date, default: null },
    lastAuditedAt: { type: Date, default: null },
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

websiteUrlSchema.index({ includeInSitemap: 1, contentStatus: 1, indexable: 1 });
websiteUrlSchema.index({ updatedAt: -1 });

export const WebsiteUrl = mongoose.model('WebsiteUrl', websiteUrlSchema);
