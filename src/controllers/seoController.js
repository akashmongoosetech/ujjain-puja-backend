import mongoose from 'mongoose';
import { SlugRedirect } from '../models/SlugRedirect.js';
import { WebsiteUrl } from '../models/WebsiteUrl.js';
import { SeoAudit } from '../models/SeoAudit.js';
import { IndexingJob } from '../models/IndexingJob.js';
import { IndexingHistory } from '../models/IndexingHistory.js';
import { WebsiteChangeLog } from '../models/WebsiteChangeLog.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { badRequest, notFound } from '../utils/ApiError.js';
import { sanitizePlainText } from '../utils/htmlSanitizer.js';
import { isValidSafeSeoUrl, normalizeBaseUrl, normalizeCanonicalUrl } from '../services/seoRules.js';
import { inferInternalSeoStatus } from '../services/aeoGeoRules.js';
import {
  generateBlogRssXml,
  generateImageSitemapXml,
  generateLlmsFullTxt,
  generateLlmsTxt,
  generateRobotsTxt,
  generateSitemapXml,
  getOrCreateSeoSettings,
  getPublicSeoBundle,
  resolveSiteBaseUrl,
  resolveSlugRedirect,
  runAdminSeoAudit,
  sanitizeSeoOverrideInput,
  analyzeEntityKeywordDensity,
  getKeywordSuggestionsForEntity,
  validateEntityKeywordStrategy,
  getAllKeywordClusters,
  getRelevantKeywordsForType,
} from '../services/seoService.js';
import {
  bulkIndexUrls,
  emitContentChange,
  getAeoGeoOverview,
  getWebsiteSeoDashboardSummary,
  runPersistentWebsiteAudit,
  submitSingleUrlForIndexing,
  submitSitemapToProviders,
  syncAllWebsiteUrls,
  syncSingleWebsiteUrl,
} from '../services/seoAutomationService.js';
import { getProvidersStatus, getIndexNowStatus as getIndexNowStatusService, submitUrlsToIndexNow } from '../services/indexingProvidersService.js';
import { processPendingJobs, retryFailedJobs, retryJobById } from '../services/seoJobQueueService.js';
import {
  generatePujaSeo,
  generateBlogSeo,
  generateCategorySeo,
  generateStaticPageSeo,
  generateHomepageSeo,
  isAiAvailable,
} from '../services/ai/seoGenerationService.js';

// ---------------------------------------------------------------------------
// PUBLIC DISCOVERY & SEO METADATA ENDPOINTS
// ---------------------------------------------------------------------------

export const getSitemapXml = asyncHandler(async (_req, res) => {
  const xml = await generateSitemapXml();
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=1800');
  res.send(xml);
});

export const getRobotsTxt = asyncHandler(async (_req, res) => {
  const txt = await generateRobotsTxt();
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(txt);
});

export const getLlmsTxt = asyncHandler(async (_req, res) => {
  const txt = await generateLlmsTxt();
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(txt);
});

export const getLlmsFullTxt = asyncHandler(async (_req, res) => {
  const txt = await generateLlmsFullTxt();
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(txt);
});

export const getBlogRssXml = asyncHandler(async (_req, res) => {
  const xml = await generateBlogRssXml();
  res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=1800');
  res.send(xml);
});

export const getImageSitemapXml = asyncHandler(async (_req, res) => {
  const xml = await generateImageSitemapXml();
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=1800');
  res.send(xml);
});

export const getPublicSeoConfig = asyncHandler(async (_req, res) => {
  const bundle = await getPublicSeoBundle();
  res.json({ success: true, data: bundle });
});

export const lookupSlugRedirect = asyncHandler(async (req, res) => {
  const { entityType, slug } = req.query;
  const redirect = await resolveSlugRedirect(entityType, slug);
  if (!redirect) {
    return res.json({ success: true, data: null });
  }
  return res.json({
    success: true,
    data: {
      entityType: redirect.entityType,
      oldSlug: redirect.oldSlug,
      newSlug: redirect.newSlug,
      targetPath: redirect.targetPath,
      statusCode: redirect.statusCode,
    },
  });
});

// ---------------------------------------------------------------------------
// ADMIN SEO MANAGEMENT & AUDIT ENDPOINTS
// ---------------------------------------------------------------------------

export const getAdminSeoSettings = asyncHandler(async (_req, res) => {
  const doc = await getOrCreateSeoSettings();
  res.json({ success: true, data: doc.toJSON() });
});

export const updateAdminSeoSettings = asyncHandler(async (req, res) => {
  const doc = await getOrCreateSeoSettings();
  const payload = req.body || {};

  if (payload.siteName !== undefined) doc.siteName = sanitizePlainText(payload.siteName, 100) || 'Ujjain Puja';
  if (payload.siteUrl !== undefined) {
    if (payload.siteUrl && !isValidSafeSeoUrl(payload.siteUrl, { allowRelative: false })) {
      throw badRequest('Site URL must be a valid http(s) origin URL.');
    }
    doc.siteUrl = payload.siteUrl ? normalizeBaseUrl(payload.siteUrl) : '';
  }
  if (payload.defaultTitleSuffix !== undefined) doc.defaultTitleSuffix = sanitizePlainText(payload.defaultTitleSuffix, 80);
  if (payload.defaultDescription !== undefined) doc.defaultDescription = sanitizePlainText(payload.defaultDescription, 320);
  if (payload.defaultOgImage !== undefined) doc.defaultOgImage = String(payload.defaultOgImage || '').trim();
  if (payload.twitterHandle !== undefined) doc.twitterHandle = sanitizePlainText(payload.twitterHandle, 60);
  if (payload.locale !== undefined) doc.locale = sanitizePlainText(payload.locale, 20) || 'en_IN';
  if (payload.contactPhone !== undefined) doc.contactPhone = sanitizePlainText(payload.contactPhone, 40);
  if (payload.contactEmail !== undefined) doc.contactEmail = sanitizePlainText(payload.contactEmail, 120);
  if (payload.verifiedStreetAddress !== undefined) doc.verifiedStreetAddress = sanitizePlainText(payload.verifiedStreetAddress, 240);
  if (payload.verifiedPostalCode !== undefined) doc.verifiedPostalCode = sanitizePlainText(payload.verifiedPostalCode, 20);
  if (Array.isArray(payload.serviceAreas)) {
    doc.serviceAreas = payload.serviceAreas.map((s) => sanitizePlainText(s, 80)).filter(Boolean);
  }
  if (payload.robotsTxtExtra !== undefined) doc.robotsTxtExtra = String(payload.robotsTxtExtra || '').trim();
  if (payload.llmsTxtIntro !== undefined) doc.llmsTxtIntro = sanitizePlainText(payload.llmsTxtIntro, 1000);
  if (payload.logoUrl !== undefined) doc.logoUrl = String(payload.logoUrl || '').trim();
  if (payload.defaultTitleTemplate !== undefined) doc.defaultTitleTemplate = sanitizePlainText(payload.defaultTitleTemplate, 140);
  if (payload.gscPropertyUrl !== undefined) doc.gscPropertyUrl = String(payload.gscPropertyUrl || '').trim();
  if (payload.bingSiteUrl !== undefined) doc.bingSiteUrl = String(payload.bingSiteUrl || '').trim();

  if (payload.automation && typeof payload.automation === 'object') {
    doc.automation = {
      autoSyncEnabled: payload.automation.autoSyncEnabled ?? doc.automation?.autoSyncEnabled ?? true,
      autoSitemapEnabled: payload.automation.autoSitemapEnabled ?? doc.automation?.autoSitemapEnabled ?? true,
      autoAeoGeoEnabled: payload.automation.autoAeoGeoEnabled ?? doc.automation?.autoAeoGeoEnabled ?? true,
      autoSubmitOnPublish: payload.automation.autoSubmitOnPublish ?? doc.automation?.autoSubmitOnPublish ?? false,
      autoAuditEnabled: payload.automation.autoAuditEnabled ?? doc.automation?.autoAuditEnabled ?? false,
      jobBatchSize: payload.automation.jobBatchSize ?? doc.automation?.jobBatchSize ?? 10,
      maxJobRetries: payload.automation.maxJobRetries ?? doc.automation?.maxJobRetries ?? 3,
    };
  }

  if (Array.isArray(payload.pageOverrides)) {
    try {
      const seenPaths = new Set();
      const cleaned = [];
      for (const item of payload.pageOverrides) {
        const sanitized = sanitizeSeoOverrideInput(item);
        if (seenPaths.has(sanitized.path)) continue;
        seenPaths.add(sanitized.path);
        cleaned.push(sanitized);
      }
      doc.pageOverrides = cleaned;
    } catch (err) {
      throw badRequest(err.message);
    }
  }

  doc.updatedBy = req.auth?.id || null;
  await doc.save();

  await emitContentChange({
    entityType: 'SEO_SETTING',
    entityId: String(doc._id),
    eventType: 'UPDATED',
    affectedPath: '/',
    summary: 'Global SEO & automation settings updated.',
    adminId: req.auth?.id || null,
  });

  res.json({
    success: true,
    message: 'SEO settings saved successfully.',
    data: doc.toJSON(),
  });
});

export const getAdminSeoAudit = asyncHandler(async (_req, res) => {
  const report = await runAdminSeoAudit();
  res.json({ success: true, data: report });
});

export const listAdminRedirects = asyncHandler(async (_req, res) => {
  const items = await SlugRedirect.find({}).sort({ updatedAt: -1 }).limit(200);
  res.json({ success: true, data: items.map((r) => r.toJSON()) });
});

export const createAdminRedirect = asyncHandler(async (req, res) => {
  const { entityType, oldSlug, newSlug, targetPath, statusCode = 301 } = req.body;
  if (oldSlug === newSlug) {
    throw badRequest('Old slug and new slug cannot be identical.');
  }

  const created = await SlugRedirect.findOneAndUpdate(
    { entityType, oldSlug },
    {
      $set: {
        newSlug,
        targetPath,
        statusCode,
        createdBy: req.auth?.id || null,
      },
    },
    { upsert: true, new: true }
  );

  res.status(201).json({
    success: true,
    message: 'Redirect rule saved.',
    data: created.toJSON(),
  });
});

export const deleteAdminRedirect = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw badRequest('Invalid redirect ID.');
  }
  const deleted = await SlugRedirect.findByIdAndDelete(id);
  if (!deleted) {
    throw notFound('Redirect rule not found.');
  }
  res.json({ success: true, message: 'Redirect rule deleted.' });
});

// ---------------------------------------------------------------------------
// DYNAMIC WEBSITE SEO, INDEXING, AEO/GEO, AUDIT & AUTOMATION ENDPOINTS
// ---------------------------------------------------------------------------

export const getWebsiteSeoDashboard = asyncHandler(async (_req, res) => {
  const data = await getWebsiteSeoDashboardSummary();
  res.json({ success: true, data });
});

export const listWebsiteUrls = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
  const search = String(req.query.search || '').trim();
  const filterKey = String(req.query.filter || 'ALL').toUpperCase();
  const pageType = String(req.query.pageType || '').toUpperCase();
  const sortKey = String(req.query.sort || 'updatedAt');

  const query = { contentStatus: { $ne: 'DELETED' } };

  if (pageType && ['STATIC', 'PUJA', 'CATEGORY', 'BLOG', 'SERVICE', 'LEGAL'].includes(pageType)) {
    query.pageType = pageType;
  }

  switch (filterKey) {
    case 'INDEXED':
      query.externalIndexingStatus = 'INDEXED_VERIFIED';
      break;
    case 'NOT_VERIFIED':
      query.externalIndexingStatus = 'NOT_VERIFIED';
      break;
    case 'SUBMITTED':
      query.externalIndexingStatus = 'SUBMITTED';
      break;
    case 'PENDING':
      query.externalIndexingStatus = 'PENDING';
      break;
    case 'FAILED':
      query.externalIndexingStatus = 'FAILED';
      break;
    case 'NOINDEX':
      query.noIndex = true;
      break;
    case 'MISSING_SEO':
      query.seoStatus = 'MISSING_SEO';
      break;
    case 'SITEMAP_EXCLUDED':
      query.includeInSitemap = false;
      break;
    case 'RECENTLY_UPDATED':
      query.lastModifiedAt = { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) };
      break;
    case 'DELETED':
      query.contentStatus = 'DELETED';
      break;
    default:
      break;
  }

  if (search) {
    const safeRegex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    query.$or = [
      { path: safeRegex },
      { title: safeRegex },
      { metaTitle: safeRegex },
      { url: safeRegex },
    ];
  }

  const sortMap = {
    updatedAt: { updatedAt: -1 },
    aeoScore: { aeoScore: -1 },
    geoScore: { geoScore: -1 },
    path: { path: 1 },
    lastSubmittedAt: { lastSubmittedAt: -1 },
    lastAuditedAt: { lastAuditedAt: -1 },
  };
  const sort = sortMap[sortKey] || { updatedAt: -1 };

  const [items, total] = await Promise.all([
    WebsiteUrl.find(query)
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit),
    WebsiteUrl.countDocuments(query),
  ]);

  res.json({
    success: true,
    data: {
      items: items.map((doc) => doc.toJSON()),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    },
  });
});

export const getWebsiteUrlDetails = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw badRequest('Invalid URL record ID.');
  }
  const doc = await WebsiteUrl.findById(id);
  if (!doc) {
    throw notFound('Website URL record not found.');
  }
  const history = await IndexingHistory.find({ path: doc.path })
    .sort({ createdAt: -1 })
    .limit(25);
  res.json({
    success: true,
    data: {
      url: doc.toJSON(),
      history: history.map((h) => h.toJSON()),
    },
  });
});

export const patchWebsiteUrlRecord = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw badRequest('Invalid URL record ID.');
  }
  const doc = await WebsiteUrl.findById(id);
  if (!doc) {
    throw notFound('Website URL record not found.');
  }

  const settings = await getOrCreateSeoSettings();
  const baseUrl = resolveSiteBaseUrl(settings);
  const body = req.body || {};

  if (body.metaTitle !== undefined) {
    doc.metaTitle = sanitizePlainText(body.metaTitle, 200);
    doc.customSeoProtected = true;
  }
  if (body.metaDescription !== undefined) {
    doc.metaDescription = sanitizePlainText(body.metaDescription, 360);
    doc.customSeoProtected = true;
  }
  if (body.canonicalUrl !== undefined) {
    doc.canonicalUrl = body.canonicalUrl
      ? normalizeCanonicalUrl(body.canonicalUrl, baseUrl, doc.path)
      : normalizeCanonicalUrl(doc.path, baseUrl, doc.path);
    doc.customSeoProtected = true;
  }
  if (body.imageAlt !== undefined) {
    doc.imageAlt = sanitizePlainText(body.imageAlt, 300);
  }
  if (body.noIndex !== undefined) {
    doc.noIndex = Boolean(body.noIndex);
    doc.indexable = doc.contentStatus === 'PUBLISHED' && !doc.noIndex;
    if (doc.noIndex) {
      doc.includeInSitemap = false;
      doc.externalIndexingStatus = 'EXCLUDED';
    } else if (doc.externalIndexingStatus === 'EXCLUDED') {
      doc.externalIndexingStatus = 'NOT_VERIFIED';
    }
  }
  if (body.noFollow !== undefined) {
    doc.noFollow = Boolean(body.noFollow);
  }
  if (body.includeInSitemap !== undefined) {
    doc.includeInSitemap = doc.noIndex || doc.contentStatus !== 'PUBLISHED' ? false : Boolean(body.includeInSitemap);
  }
  if (body.customSeoProtected !== undefined) {
    doc.customSeoProtected = Boolean(body.customSeoProtected);
  }

  const { seoStatus, issues } = inferInternalSeoStatus({
    metaTitle: doc.metaTitle,
    metaDescription: doc.metaDescription,
    canonicalUrl: doc.canonicalUrl,
    imageUrl: doc.imageUrl,
    imageAlt: doc.imageAlt,
    noIndex: doc.noIndex,
    contentStatus: doc.contentStatus,
  });
  doc.seoStatus = seoStatus;
  doc.seoIssues = issues;
  doc.lastModifiedAt = new Date();
  await doc.save();

  await IndexingHistory.create({
    actionType: 'STATUS_CHANGE',
    affectedUrl: doc.url,
    path: doc.path,
    provider: 'INTERNAL',
    operation: 'UPDATE_URL_RECORD',
    internalStatus: 'SUCCESS',
    externalStatus: 'NOT_APPLICABLE',
    providerResponse: 'Manual URL SEO/indexing flags updated.',
    initiatedBy: 'ADMIN',
    adminId: req.auth?.id || null,
  });

  res.json({
    success: true,
    message: 'Website URL updated.',
    data: doc.toJSON(),
  });
});

export const triggerSyncAllUrls = asyncHandler(async (req, res) => {
  const result = await syncAllWebsiteUrls({
    initiatedBy: 'ADMIN',
    adminId: req.auth?.id || null,
  });
  res.json({
    success: true,
    message: `Synchronized ${result.syncedCount} website URLs.`,
    data: result,
  });
});

export const triggerSyncSingleUrl = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const data = await syncSingleWebsiteUrl(id, {
    initiatedBy: 'ADMIN',
    adminId: req.auth?.id || null,
  });
  res.json({
    success: true,
    message: 'URL SEO record synchronized.',
    data,
  });
});

export const triggerIndexSingleUrl = asyncHandler(async (req, res) => {
  const { urlId, path, provider, action } = req.body;
  try {
    const outcome = await submitSingleUrlForIndexing({
      urlId,
      path,
      provider: provider || 'BING_WEBMASTER',
      action: action || 'SUBMIT',
      initiatedBy: 'ADMIN',
      adminId: req.auth?.id || null,
    });
    res.json({
      success: outcome.result.ok,
      message: outcome.result.ok
        ? `${outcome.result.provider} ${outcome.result.operation} completed (${outcome.result.externalStatus}).`
        : outcome.result.error || 'Provider action did not complete.',
      data: outcome,
    });
  } catch (err) {
    throw badRequest(err.message);
  }
});

export const triggerReindexSingleUrl = asyncHandler(async (req, res) => {
  const { urlId, path, provider } = req.body;
  try {
    const outcome = await submitSingleUrlForIndexing({
      urlId,
      path,
      provider: provider || 'BING_WEBMASTER',
      action: 'REINDEX',
      initiatedBy: 'ADMIN',
      adminId: req.auth?.id || null,
    });
    res.json({
      success: outcome.result.ok,
      message: outcome.result.ok
        ? `${outcome.result.provider} reindex request submitted.`
        : outcome.result.error || 'Reindex action did not complete.',
      data: outcome,
    });
  } catch (err) {
    throw badRequest(err.message);
  }
});

export const triggerBulkIndex = asyncHandler(async (req, res) => {
  const { urlIds, provider, action } = req.body;
  const summary = await bulkIndexUrls({
    urlIds,
    provider,
    action,
    adminId: req.auth?.id || null,
  });
  res.json({
    success: true,
    message: `Queued ${summary.queuedCount} indexing job(s) (${summary.deduplicatedCount} deduplicated).`,
    data: summary,
  });
});

export const triggerRegenerateSitemap = asyncHandler(async (req, res) => {
  const xml = await generateSitemapXml();
  const settings = await getOrCreateSeoSettings();
  settings.lastSitemapGeneratedAt = new Date();
  await settings.save();

  await IndexingHistory.create({
    actionType: 'SITEMAP_REGENERATE',
    affectedUrl: `${resolveSiteBaseUrl(settings)}/sitemap.xml`,
    path: '/sitemap.xml',
    provider: 'INTERNAL',
    operation: 'REGENERATE_SITEMAP',
    internalStatus: 'SUCCESS',
    externalStatus: 'NOT_APPLICABLE',
    providerResponse: `Generated valid XML sitemap (${xml.length} bytes).`,
    initiatedBy: 'ADMIN',
    adminId: req.auth?.id || null,
  });

  res.json({
    success: true,
    message: 'XML sitemap regenerated successfully.',
    data: {
      bytes: xml.length,
      urlCount: (xml.match(/<url>/g) || []).length,
      generatedAt: settings.lastSitemapGeneratedAt.toISOString(),
    },
  });
});

export const triggerRegenerateImageSitemap = asyncHandler(async (req, res) => {
  const xml = await generateImageSitemapXml();
  const settings = await getOrCreateSeoSettings();
  settings.lastImageSitemapGeneratedAt = new Date();
  await settings.save();

  await IndexingHistory.create({
    actionType: 'SITEMAP_REGENERATE',
    affectedUrl: `${resolveSiteBaseUrl(settings)}/image-sitemap.xml`,
    path: '/image-sitemap.xml',
    provider: 'INTERNAL',
    operation: 'REGENERATE_IMAGE_SITEMAP',
    internalStatus: 'SUCCESS',
    externalStatus: 'NOT_APPLICABLE',
    providerResponse: `Generated valid image XML sitemap (${xml.length} bytes).`,
    initiatedBy: 'ADMIN',
    adminId: req.auth?.id || null,
  });

  res.json({
    success: true,
    message: 'Image XML sitemap regenerated successfully.',
    data: {
      bytes: xml.length,
      urlCount: (xml.match(/<url>/g) || []).length,
      imageCount: (xml.match(/<image:image>/g) || []).length,
      generatedAt: settings.lastImageSitemapGeneratedAt.toISOString(),
    },
  });
});

export const triggerSubmitSitemap = asyncHandler(async (req, res) => {
  const { provider } = req.body || {};
  const data = await submitSitemapToProviders({
    provider: provider || 'ALL',
    initiatedBy: 'ADMIN',
    adminId: req.auth?.id || null,
  });
  const anyOk = data.results.some((r) => r.ok);
  res.json({
    success: true,
    message: anyOk
      ? 'Sitemap submission request processed by connected provider(s).'
      : 'Sitemap validated locally. No search engine API is currently connected for live submission.',
    data,
  });
});

export const triggerSyncLlms = asyncHandler(async (req, res) => {
  const txt = await generateLlmsTxt();
  const settings = await getOrCreateSeoSettings();
  settings.lastLlmsSyncAt = new Date();
  await settings.save();

  await IndexingHistory.create({
    actionType: 'LLMS_SYNC',
    affectedUrl: `${resolveSiteBaseUrl(settings)}/llms.txt`,
    path: '/llms.txt',
    provider: 'INTERNAL',
    operation: 'SYNC_LLMS',
    internalStatus: 'SUCCESS',
    externalStatus: 'NOT_APPLICABLE',
    providerResponse: `Synchronized llms.txt (${txt.length} bytes).`,
    initiatedBy: 'ADMIN',
    adminId: req.auth?.id || null,
  });

  res.json({
    success: true,
    message: 'llms.txt synchronized successfully.',
    data: { bytes: txt.length, syncedAt: settings.lastLmsSyncAt.toISOString() },
  });
});

export const triggerSubmitIndexNow = asyncHandler(async (req, res) => {
  const { urls, path } = req.body || {};

  let urlsToSubmit = urls;
  if (!urlsToSubmit && path) {
    const settings = await getOrCreateSeoSettings();
    const baseUrl = resolveSiteBaseUrl(settings);
    urlsToSubmit = [`${baseUrl}${path}`];
  }

  const result = await submitUrlsToIndexNow({ urls: urlsToSubmit });

  res.json({
    success: result.ok,
    message: result.ok
      ? `IndexNow submission completed: ${result.submittedCount || 0} URL(s) submitted.`
      : result.error || 'IndexNow submission failed.',
    data: result,
  });
});

export const getIndexNowStatus = asyncHandler(async (_req, res) => {
  const data = getIndexNowStatusService();
  res.json({ success: true, data });
});

export const getAeoGeoStatus = asyncHandler(async (_req, res) => {
  const data = await getAeoGeoOverview();
  res.json({ success: true, data });
});

export const triggerRefreshAeoGeo = asyncHandler(async (req, res) => {
  const result = await syncAllWebsiteUrls({
    initiatedBy: 'ADMIN',
    adminId: req.auth?.id || null,
  });
  const overview = await getAeoGeoOverview();
  res.json({
    success: true,
    message: `Refreshed factual AEO/GEO analysis for ${result.syncedCount} URLs.`,
    data: overview,
  });
});

export const triggerRunAudit = asyncHandler(async (req, res) => {
  const { scope = 'FULL', targetPaths = [] } = req.body || {};
  const audit = await runPersistentWebsiteAudit({
    scope,
    targetPaths,
    initiatedBy: 'ADMIN',
    adminId: req.auth?.id || null,
  });
  res.json({
    success: true,
    message: `Audit completed: ${audit.summary.urlsChecked} URLs checked.`,
    data: audit,
  });
});

export const listSeoAudits = asyncHandler(async (_req, res) => {
  const items = await SeoAudit.find({}).sort({ createdAt: -1 }).limit(20);
  res.json({ success: true, data: items.map((d) => d.toJSON()) });
});

export const listIndexingJobs = asyncHandler(async (req, res) => {
  const status = String(req.query.status || '').toUpperCase();
  const query = status && ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED'].includes(status)
    ? { status }
    : {};
  const items = await IndexingJob.find(query).sort({ createdAt: -1 }).limit(80);
  res.json({ success: true, data: items.map((j) => j.toJSON()) });
});

export const triggerProcessJobsNow = asyncHandler(async (_req, res) => {
  const outcome = await processPendingJobs({ limit: 10 });
  res.json({
    success: true,
    message: `Processed ${outcome.processed} job(s): ${outcome.completed} completed, ${outcome.failed} failed.`,
    data: outcome,
  });
});

export const triggerRetryJob = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw badRequest('Invalid job ID.');
  }
  const job = await retryJobById(id);
  if (!job) throw notFound('Job not found.');
  res.json({ success: true, message: 'Job re-queued for execution.', data: job });
});

export const triggerRetryFailedJobs = asyncHandler(async (_req, res) => {
  const outcome = await retryFailedJobs();
  res.json({
    success: true,
    message: `Re-queued ${outcome.retriedCount} failed job(s).`,
    data: outcome,
  });
});

export const listIndexingHistory = asyncHandler(async (req, res) => {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 60));
  const provider = String(req.query.provider || '').toUpperCase();
  const query = provider && ['INTERNAL', 'GOOGLE_SEARCH_CONSOLE', 'BING_WEBMASTER'].includes(provider)
    ? { provider }
    : {};
  const items = await IndexingHistory.find(query).sort({ createdAt: -1 }).limit(limit);
  res.json({ success: true, data: items.map((h) => h.toJSON()) });
});

export const listWebsiteChangeLogs = asyncHandler(async (_req, res) => {
  const items = await WebsiteChangeLog.find({}).sort({ createdAt: -1 }).limit(60);
  res.json({ success: true, data: items.map((c) => c.toJSON()) });
});

export const getSearchEngineProviders = asyncHandler(async (_req, res) => {
  const settings = await getOrCreateSeoSettings();
  res.json({ success: true, data: getProvidersStatus(settings) });
});

export const triggerBuildSync = asyncHandler(async (req, res) => {
  const { buildVersion = '', routes = [] } = req.body || {};
  await WebsiteChangeLog.create({
    entityType: 'FRONTEND_BUILD',
    entityId: buildVersion || new Date().toISOString(),
    eventType: 'DEPLOY_SYNC',
    affectedPath: '/',
    summary: `Deployment/build sync triggered${buildVersion ? ` (v${buildVersion})` : ''}.`,
    autoSyncQueued: false,
    adminId: req.auth?.id || null,
  });
  const outcome = await syncAllWebsiteUrls({
    initiatedBy: 'BUILD_SYNC',
    adminId: req.auth?.id || null,
    extraRoutes: routes,
    markBuildSync: true,
  });
  res.json({
    success: true,
    message: `Build sync completed: ${outcome.syncedCount} URLs synchronized.`,
    data: outcome,
  });
});

// ---------------------------------------------------------------------------
// AI-POWERED SEO GENERATION ENDPOINTS (Phase 3)
// ---------------------------------------------------------------------------

export const generateAiSeoForPuja = asyncHandler(async (req, res) => {
  if (!isAiAvailable()) {
    throw badRequest('AI provider not configured. Set GEMINI_API_KEY or OPENAI_API_KEY in environment.');
  }
  const { name, slug, category, shortDescription, significance, location, packages, faqs } = req.body || {};
  if (!name || !slug) {
    throw badRequest('Puja name and slug are required.');
  }
  const result = await generatePujaSeo({ name, slug, category, shortDescription, significance, location, packages, faqs });
  res.json({ success: true, message: 'AI SEO generated for Puja.', data: result });
});

export const generateAiSeoForBlog = asyncHandler(async (req, res) => {
  if (!isAiAvailable()) {
    throw badRequest('AI provider not configured. Set GEMINI_API_KEY or OPENAI_API_KEY in environment.');
  }
  const { title, slug, excerpt, content, category, tags, author } = req.body || {};
  if (!title || !slug) {
    throw badRequest('Blog title and slug are required.');
  }
  const result = await generateBlogSeo({ title, slug, excerpt, content, category, tags, author });
  res.json({ success: true, message: 'AI SEO generated for Blog.', data: result });
});

export const generateAiSeoForCategory = asyncHandler(async (req, res) => {
  if (!isAiAvailable()) {
    throw badRequest('AI provider not configured. Set GEMINI_API_KEY or OPENAI_API_KEY in environment.');
  }
  const { name, slug, description, pujas } = req.body || {};
  if (!name || !slug) {
    throw badRequest('Category name and slug are required.');
  }
  const result = await generateCategorySeo({ name, slug, description, pujas });
  res.json({ success: true, message: 'AI SEO generated for Category.', data: result });
});

export const generateAiSeoForStaticPage = asyncHandler(async (req, res) => {
  if (!isAiAvailable()) {
    throw badRequest('AI provider not configured. Set GEMINI_API_KEY or OPENAI_API_KEY in environment.');
  }
  const { path, label, existingContent } = req.body || {};
  if (!path || !label) {
    throw badRequest('Page path and label are required.');
  }
  const result = await generateStaticPageSeo({ path, label, existingContent });
  res.json({ success: true, message: 'AI SEO generated for Static Page.', data: result });
});

export const generateAiSeoForHomepage = asyncHandler(async (req, res) => {
  if (!isAiAvailable()) {
    throw badRequest('AI provider not configured. Set GEMINI_API_KEY or OPENAI_API_KEY in environment.');
  }
  const { featuredPujas, categories, testimonials, services } = req.body || {};
  const result = await generateHomepageSeo({ featuredPujas, categories, testimonials, services });
  res.json({ success: true, message: 'AI SEO generated for Homepage.', data: result });
});

// ---------------------------------------------------------------------------
// KEYWORD STRATEGY ENDPOINTS (Phase 5)
// ---------------------------------------------------------------------------

export const analyzeKeywordDensity = asyncHandler(async (req, res) => {
  const { entityType, entityId, entityData } = req.body || {};
  if (!entityType || !entityData) {
    throw badRequest('entityType and entityData are required.');
  }
  const result = await analyzeEntityKeywordDensity(entityType, entityId, entityData);
  res.json({ success: true, message: 'Keyword density analysis completed.', data: result });
});

export const getKeywordSuggestions = asyncHandler(async (req, res) => {
  const { entityType, entityData, existingKeywords } = req.body || {};
  if (!entityType || !entityData) {
    throw badRequest('entityType and entityData are required.');
  }
  const result = await getKeywordSuggestionsForEntity(entityType, entityData, existingKeywords || []);
  res.json({ success: true, message: 'Keyword suggestions generated.', data: result });
});

export const validateKeywordStrategy = asyncHandler(async (req, res) => {
  const { entityType, entityData } = req.body || {};
  if (!entityType || !entityData) {
    throw badRequest('entityType and entityData are required.');
  }
  const result = await validateEntityKeywordStrategy(entityType, entityData);
  res.json({ success: true, message: 'Keyword strategy validation completed.', data: result });
});

export const getKeywordClusters = asyncHandler(async (_req, res) => {
  const clusters = await getAllKeywordClusters();
  res.json({ success: true, message: 'Keyword clusters retrieved.', data: clusters });
});

export const getRelevantKeywords = asyncHandler(async (req, res) => {
  const { contentType, customKeywords } = req.body || {};
  if (!contentType) {
    throw badRequest('contentType is required.');
  }
  const keywords = await getRelevantKeywordsForType(contentType, customKeywords || []);
  res.json({ success: true, message: 'Relevant keywords retrieved.', data: { contentType, keywords } });
});
