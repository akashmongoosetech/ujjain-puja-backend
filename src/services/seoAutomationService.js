import mongoose from 'mongoose';
import { WebsiteUrl } from '../models/WebsiteUrl.js';
import { SeoAudit } from '../models/SeoAudit.js';
import { IndexingHistory } from '../models/IndexingHistory.js';
import { WebsiteChangeLog } from '../models/WebsiteChangeLog.js';
import { IndexingJob } from '../models/IndexingJob.js';
import { Puja } from '../models/Puja.js';
import { Category } from '../models/Category.js';
import { Blog } from '../models/Blog.js';
import {
  STATIC_INDEXABLE_ROUTES,
  buildFallbackDescription,
  buildFallbackTitle,
  isPrivateOrExcludedPath,
  isValidSafeSeoUrl,
  normalizeCanonicalUrl,
  normalizeRoutePath,
  truncateText,
} from './seoRules.js';
import {
  analyzeAeoReadiness,
  analyzeGeoReadiness,
  classifyPageType,
  computeAuditSeverity,
  inferInternalSeoStatus,
} from './aeoGeoRules.js';
import {
  generateLlmsTxt,
  generateSitemapXml,
  getOrCreateSeoSettings,
  resolveSiteBaseUrl,
} from './seoService.js';
import {
  getProvidersStatus,
  getIndexNowStatus,
  inspectUrlInGsc,
  requestGscDirectIndexing,
  submitSitemapToBing,
  submitSitemapToGsc,
  submitUrlToBing,
  submitUrlsToIndexNow,
} from './indexingProvidersService.js';

function formatDocError(err) {
  return String(err?.message || 'Unknown error').slice(0, 1000);
}

async function logHistory({
  actionType,
  affectedUrl = '',
  path = '',
  provider = 'INTERNAL',
  operation = '',
  internalStatus = 'SUCCESS',
  externalStatus = 'NOT_APPLICABLE',
  httpStatus = null,
  providerResponse = '',
  errorMessage = '',
  retryCount = 0,
  initiatedBy = 'AUTOMATIC',
  adminId = null,
}) {
  try {
    return await IndexingHistory.create({
      actionType,
      affectedUrl,
      path,
      provider,
      operation,
      internalStatus,
      externalStatus,
      httpStatus,
      providerResponse: String(providerResponse || '').slice(0, 2000),
      errorMessage: String(errorMessage || '').slice(0, 1500),
      retryCount,
      initiatedBy,
      adminId: adminId || null,
      requestedAt: new Date(),
      completedAt: new Date(),
    });
  } catch {
    return null;
  }
}

async function enqueueDeduplicatedJob({
  jobType,
  payload = {},
  dedupeKey = '',
  priority = 5,
  maxAttempts = 3,
  initiatedBy = 'AUTOMATIC',
  adminId = null,
}) {
  if (dedupeKey) {
    const existing = await IndexingJob.findOne({
      dedupeKey,
      status: { $in: ['PENDING', 'PROCESSING'] },
    }).lean();
    if (existing) {
      return { queued: false, job: existing, deduplicated: true };
    }
  }

  const created = await IndexingJob.create({
    jobType,
    payload,
    dedupeKey,
    priority,
    maxAttempts,
    status: 'PENDING',
    runAfter: new Date(),
    initiatedBy,
    adminId: adminId || null,
  });

  return { queued: true, job: created.toJSON(), deduplicated: false };
}

function buildAeoGeoForRecord({
  title,
  metaTitle,
  metaDescription,
  content,
  canonicalUrl,
  schemaTypes,
  faqs,
  settings,
  hasInternalLinks = true,
}) {
  const aeo = analyzeAeoReadiness({
    title: metaTitle || title,
    description: metaDescription,
    content,
    headings: [],
    faqs: Array.isArray(faqs) ? faqs : [],
    hasCanonical: Boolean(canonicalUrl),
    schemaTypes,
    hasInternalLinks,
  });

  const geo = analyzeGeoReadiness({
    title: metaTitle || title,
    description: metaDescription,
    content,
    serviceAreas: settings.serviceAreas || ['Ujjain', 'Indore', 'Nalkheda', 'Omkareshwar'],
    brandName: settings.siteName || 'Ujjain Puja',
    hasContact: Boolean(settings.contactPhone || settings.contactEmail),
    hasOrgSchema: true,
  });

  return { aeo, geo };
}

async function upsertWebsiteUrlEntry({
  path,
  baseUrl,
  settings,
  title,
  fallbackMetaTitle,
  fallbackMetaDescription,
  customMetaTitle = '',
  customMetaDescription = '',
  customCanonicalUrl = '',
  content = '',
  faqs = [],
  pageType,
  sourceType,
  sourceId = '',
  slug = '',
  contentStatus = 'PUBLISHED',
  noIndex = false,
  noFollow = false,
  schemaTypes = ['WebPage'],
  imageUrl = '',
  imageAlt = '',
  lastModifiedAt = null,
}) {
  const normalizedPath = normalizeRoutePath(path);
  const fullUrl = normalizeCanonicalUrl(normalizedPath, baseUrl, normalizedPath);
  const existing = await WebsiteUrl.findOne({ path: normalizedPath });

  const hasCustomOverride = Boolean(customMetaTitle || customMetaDescription || customCanonicalUrl);
  const isProtected = Boolean(existing?.customSeoProtected || hasCustomOverride);

  // Never overwrite manually protected custom SEO metadata automatically
  const metaTitle = existing?.customSeoProtected && existing.metaTitle
    ? existing.metaTitle
    : customMetaTitle || fallbackMetaTitle || buildFallbackTitle(title, settings.siteName || 'Ujjain Puja');

  const metaDescription = existing?.customSeoProtected && existing.metaDescription
    ? existing.metaDescription
    : customMetaDescription || fallbackMetaDescription || '';

  const canonicalUrl = existing?.customSeoProtected && existing.canonicalUrl
    ? existing.canonicalUrl
    : customCanonicalUrl
      ? normalizeCanonicalUrl(customCanonicalUrl, baseUrl, normalizedPath)
      : fullUrl;

  const effectiveNoIndex = Boolean(noIndex || isPrivateOrExcludedPath(normalizedPath));
  const indexable = contentStatus === 'PUBLISHED' && !effectiveNoIndex;
  const includeInSitemap = existing
    ? (contentStatus !== 'PUBLISHED' || effectiveNoIndex ? false : existing.includeInSitemap)
    : indexable;

  const { seoStatus, issues } = inferInternalSeoStatus({
    metaTitle,
    metaDescription,
    canonicalUrl,
    imageUrl,
    imageAlt,
    noIndex: effectiveNoIndex,
    contentStatus,
  });

  const { aeo, geo } = buildAeoGeoForRecord({
    title,
    metaTitle,
    metaDescription,
    content,
    canonicalUrl,
    schemaTypes,
    faqs,
    settings,
  });

  const nextExternalStatus = !indexable
    ? 'EXCLUDED'
    : existing?.externalIndexingStatus === 'EXCLUDED'
      ? 'NOT_VERIFIED'
      : existing?.externalIndexingStatus || 'NOT_VERIFIED';

  const now = new Date();
  if (existing) {
    existing.url = fullUrl;
    existing.title = truncateText(title, 200);
    existing.metaTitle = truncateText(metaTitle, 200);
    existing.metaDescription = truncateText(metaDescription, 360);
    existing.canonicalUrl = canonicalUrl;
    existing.pageType = pageType || classifyPageType(normalizedPath);
    existing.sourceType = sourceType;
    existing.sourceId = String(sourceId || '');
    existing.slug = String(slug || '');
    existing.contentStatus = contentStatus;
    existing.indexable = indexable;
    existing.noIndex = effectiveNoIndex;
    existing.noFollow = Boolean(noFollow);
    existing.includeInSitemap = includeInSitemap;
    existing.seoStatus = seoStatus;
    existing.seoIssues = issues;
    existing.schemaTypes = schemaTypes;
    existing.imageUrl = String(imageUrl || '');
    existing.imageAlt = String(imageAlt || '');
    existing.customSeoProtected = isProtected;
    existing.externalIndexingStatus = nextExternalStatus;
    existing.aeoScore = aeo.score;
    existing.aeoRecommendations = aeo.recommendations;
    existing.geoScore = geo.score;
    existing.geoServiceAreas = geo.detectedAreas;
    existing.geoRecommendations = geo.recommendations;
    existing.lastModifiedAt = lastModifiedAt || existing.lastModifiedAt || now;
    existing.lastSyncedAt = now;
    await existing.save();
    return existing;
  }

  return WebsiteUrl.create({
    path: normalizedPath,
    url: fullUrl,
    title: truncateText(title, 200),
    metaTitle: truncateText(metaTitle, 200),
    metaDescription: truncateText(metaDescription, 360),
    canonicalUrl,
    pageType: pageType || classifyPageType(normalizedPath),
    sourceType,
    sourceId: String(sourceId || ''),
    slug: String(slug || ''),
    contentStatus,
    indexable,
    noIndex: effectiveNoIndex,
    noFollow: Boolean(noFollow),
    includeInSitemap,
    seoStatus,
    seoIssues: issues,
    schemaTypes,
    imageUrl: String(imageUrl || ''),
    imageAlt: String(imageAlt || ''),
    customSeoProtected: isProtected,
    externalIndexingStatus: nextExternalStatus,
    aeoScore: aeo.score,
    aeoRecommendations: aeo.recommendations,
    geoScore: geo.score,
    geoServiceAreas: geo.detectedAreas,
    geoRecommendations: geo.recommendations,
    lastModifiedAt: lastModifiedAt || now,
    lastSyncedAt: now,
  });
}

/**
 * Full synchronization of static frontend routes and all MongoDB content records.
 */
export async function syncAllWebsiteUrls({
  initiatedBy = 'ADMIN',
  adminId = null,
  extraRoutes = [],
  markBuildSync = false,
} = {}) {
  const [settings, pujas, categories, blogs] = await Promise.all([
    getOrCreateSeoSettings(),
    Puja.find({}).select('name slug shortDescription fullDescription faqs image imageAlt isActive seo updatedAt').lean(),
    Category.find({}).select('name slug description image isActive updatedAt').lean(),
    Blog.find({}).select('title slug excerpt content faqs featuredImage featuredImageAltText status seo publishedAt updatedAt').lean(),
  ]);

  const baseUrl = resolveSiteBaseUrl(settings);
  const overrideMap = new Map(
    (settings.pageOverrides || []).map((ov) => [normalizeRoutePath(ov.path), ov])
  );

  const activePaths = new Set();
  let syncedCount = 0;

  const combinedStatic = [...STATIC_INDEXABLE_ROUTES];
  const seenStatic = new Set(combinedStatic.map((r) => normalizeRoutePath(r.path)));
  for (const r of extraRoutes) {
    if (!r || !r.path) continue;
    const norm = normalizeRoutePath(r.path);
    if (seenStatic.has(norm) || isPrivateOrExcludedPath(norm)) continue;
    seenStatic.add(norm);
    combinedStatic.push({ path: norm, label: r.label || norm, changefreq: 'monthly', priority: 0.6 });
  }

  for (const route of combinedStatic) {
    const normPath = normalizeRoutePath(route.path);
    activePaths.add(normPath);
    const ov = overrideMap.get(normPath);
    await upsertWebsiteUrlEntry({
      path: normPath,
      baseUrl,
      settings,
      title: ov?.label || route.label,
      fallbackMetaTitle: buildFallbackTitle(route.label, settings.siteName || 'Ujjain Puja'),
      fallbackMetaDescription: ov?.metaDescription || (normPath === '/' ? settings.defaultDescription : ''),
      customMetaTitle: ov?.metaTitle || '',
      customMetaDescription: ov?.metaDescription || '',
      customCanonicalUrl: ov?.canonicalUrl || '',
      content: `${route.label} ${ov?.metaDescription || ''} ${(settings.serviceAreas || []).join(' ')}`,
      pageType: classifyPageType(normPath),
      sourceType: 'FRONTEND_ROUTE',
      sourceId: normPath,
      slug: normPath,
      contentStatus: 'PUBLISHED',
      noIndex: Boolean(ov?.noIndex),
      noFollow: Boolean(ov?.noFollow),
      schemaTypes: [ov?.schemaType || 'WebPage'],
      imageUrl: ov?.ogImageUrl || '',
      imageAlt: ov?.ogImageUrl ? route.label : '',
      lastModifiedAt: settings.updatedAt,
    });
    syncedCount += 1;
  }

  for (const puja of pujas) {
    if (!puja?.slug) continue;
    const p = `/pujas/${puja.slug}`;
    activePaths.add(p);
    await upsertWebsiteUrlEntry({
      path: p,
      baseUrl,
      settings,
      title: puja.name || puja.slug,
      fallbackMetaTitle: `${puja.name} in Ujjain – Vidhi, Samagri & Booking`,
      fallbackMetaDescription: buildFallbackDescription(puja.shortDescription || puja.fullDescription || ''),
      customMetaTitle: puja.seo?.metaTitle || '',
      customMetaDescription: puja.seo?.metaDescription || '',
      customCanonicalUrl: puja.seo?.canonicalUrl || '',
      content: `${puja.shortDescription || ''} ${puja.fullDescription || ''}`,
      faqs: puja.faqs || [],
      pageType: 'PUJA',
      sourceType: 'MONGODB_PUJA',
      sourceId: String(puja._id),
      slug: puja.slug,
      contentStatus: puja.isActive === false ? 'UNPUBLISHED' : 'PUBLISHED',
      noIndex: Boolean(puja.seo?.noIndex),
      noFollow: Boolean(puja.seo?.noFollow),
      schemaTypes: [puja.seo?.schemaType || 'Service'],
      imageUrl: puja.image || '',
      imageAlt: puja.imageAlt || '',
      lastModifiedAt: puja.updatedAt,
    });
    syncedCount += 1;
  }

  for (const cat of categories) {
    if (!cat?.slug) continue;
    const p = `/puja-categories/${cat.slug}`;
    activePaths.add(p);
    await upsertWebsiteUrlEntry({
      path: p,
      baseUrl,
      settings,
      title: cat.name || cat.slug,
      fallbackMetaTitle: buildFallbackTitle(`${cat.name} Pujas in Ujjain`, settings.siteName || 'Ujjain Puja'),
      fallbackMetaDescription: buildFallbackDescription(cat.description || ''),
      content: cat.description || '',
      pageType: 'CATEGORY',
      sourceType: 'MONGODB_CATEGORY',
      sourceId: String(cat._id),
      slug: cat.slug,
      contentStatus: cat.isActive === false ? 'UNPUBLISHED' : 'PUBLISHED',
      schemaTypes: ['CollectionPage'],
      imageUrl: cat.image || '',
      imageAlt: cat.image ? cat.name : '',
      lastModifiedAt: cat.updatedAt,
    });
    syncedCount += 1;
  }

  for (const blog of blogs) {
    if (!blog?.slug) continue;
    const p = `/blog/${blog.slug}`;
    activePaths.add(p);
    await upsertWebsiteUrlEntry({
      path: p,
      baseUrl,
      settings,
      title: blog.title || blog.slug,
      fallbackMetaTitle: buildFallbackTitle(blog.title, settings.siteName || 'Ujjain Puja'),
      fallbackMetaDescription: buildFallbackDescription(blog.excerpt || blog.content || ''),
      customMetaTitle: blog.seo?.metaTitle || '',
      customMetaDescription: blog.seo?.metaDescription || '',
      customCanonicalUrl: blog.seo?.canonicalUrl || '',
      content: `${blog.excerpt || ''} ${blog.content || ''}`,
      faqs: blog.faqs || [],
      pageType: 'BLOG',
      sourceType: 'MONGODB_BLOG',
      sourceId: String(blog._id),
      slug: blog.slug,
      contentStatus: blog.status === 'PUBLISHED' ? 'PUBLISHED' : blog.status === 'DRAFT' ? 'DRAFT' : 'UNPUBLISHED',
      noIndex: Boolean(blog.seo?.noIndex),
      noFollow: Boolean(blog.seo?.noFollow),
      schemaTypes: ['BlogPosting'],
      imageUrl: blog.featuredImage || '',
      imageAlt: blog.featuredImageAltText || '',
      lastModifiedAt: blog.updatedAt || blog.publishedAt,
    });
    syncedCount += 1;
  }

  // Mark stale dynamic URLs as DELETED and remove from sitemap
  const staleResult = await WebsiteUrl.updateMany(
    {
      path: { $nin: Array.from(activePaths) },
      contentStatus: { $ne: 'DELETED' },
    },
    {
      $set: {
        contentStatus: 'DELETED',
        indexable: false,
        includeInSitemap: false,
        seoStatus: 'EXCLUDED',
        externalIndexingStatus: 'EXCLUDED',
        lastSyncedAt: new Date(),
      },
    }
  );

  // Refresh sitemap & llms timestamps
  const now = new Date();
  await Promise.all([generateSitemapXml(), generateLlmsTxt()]);
  settings.lastFullSyncAt = now;
  settings.lastSitemapGeneratedAt = now;
  settings.lastLlmsSyncAt = now;
  if (markBuildSync) settings.lastBuildSyncAt = now;
  await settings.save();

  await logHistory({
    actionType: markBuildSync ? 'BUILD_SYNC' : 'SEO_SYNC',
    affectedUrl: baseUrl,
    path: '/',
    provider: 'INTERNAL',
    operation: 'SYNC_ALL_URLS',
    internalStatus: 'SUCCESS',
    externalStatus: 'NOT_APPLICABLE',
    providerResponse: `Synced ${syncedCount} URLs; marked ${staleResult.modifiedCount || 0} stale URLs deleted.`,
    initiatedBy,
    adminId,
  });

  return {
    syncedCount,
    deletedMarkedCount: staleResult.modifiedCount || 0,
    syncedAt: now.toISOString(),
  };
}

export async function syncSingleWebsiteUrl(target, { initiatedBy = 'ADMIN', adminId = null } = {}) {
  const doc = mongoose.isValidObjectId(target)
    ? await WebsiteUrl.findById(target)
    : await WebsiteUrl.findOne({ path: normalizeRoutePath(target) });

  if (!doc) {
    // Fallback to full sync if the path is newly created
    return syncAllWebsiteUrls({ initiatedBy, adminId });
  }

  const settings = await getOrCreateSeoSettings();
  const baseUrl = resolveSiteBaseUrl(settings);

  if (doc.sourceType === 'MONGODB_PUJA' && mongoose.isValidObjectId(doc.sourceId)) {
    const puja = await Puja.findById(doc.sourceId).lean();
    if (!puja) {
      doc.contentStatus = 'DELETED';
      doc.indexable = false;
      doc.includeInSitemap = false;
      doc.seoStatus = 'EXCLUDED';
      doc.lastSyncedAt = new Date();
      await doc.save();
      return doc.toJSON();
    }
    const updated = await upsertWebsiteUrlEntry({
      path: `/pujas/${puja.slug}`,
      baseUrl,
      settings,
      title: puja.name,
      fallbackMetaTitle: `${puja.name} in Ujjain – Vidhi, Samagri & Booking`,
      fallbackMetaDescription: buildFallbackDescription(puja.shortDescription || ''),
      customMetaTitle: puja.seo?.metaTitle || '',
      customMetaDescription: puja.seo?.metaDescription || '',
      customCanonicalUrl: puja.seo?.canonicalUrl || '',
      content: `${puja.shortDescription || ''} ${puja.fullDescription || ''}`,
      faqs: puja.faqs || [],
      pageType: 'PUJA',
      sourceType: 'MONGODB_PUJA',
      sourceId: String(puja._id),
      slug: puja.slug,
      contentStatus: puja.isActive === false ? 'UNPUBLISHED' : 'PUBLISHED',
      noIndex: Boolean(puja.seo?.noIndex),
      noFollow: Boolean(puja.seo?.noFollow),
      schemaTypes: [puja.seo?.schemaType || 'Service'],
      imageUrl: puja.image || '',
      imageAlt: puja.imageAlt || '',
      lastModifiedAt: puja.updatedAt,
    });
    await logHistory({
      actionType: 'SEO_SYNC',
      affectedUrl: updated.url,
      path: updated.path,
      internalStatus: 'SUCCESS',
      providerResponse: 'Single Puja URL synchronized.',
      initiatedBy,
      adminId,
    });
    return updated.toJSON();
  }

  if (doc.sourceType === 'MONGODB_BLOG' && mongoose.isValidObjectId(doc.sourceId)) {
    const blog = await Blog.findById(doc.sourceId).lean();
    if (!blog) {
      doc.contentStatus = 'DELETED';
      doc.indexable = false;
      doc.includeInSitemap = false;
      doc.seoStatus = 'EXCLUDED';
      doc.lastSyncedAt = new Date();
      await doc.save();
      return doc.toJSON();
    }
    const updated = await upsertWebsiteUrlEntry({
      path: `/blog/${blog.slug}`,
      baseUrl,
      settings,
      title: blog.title,
      fallbackMetaTitle: buildFallbackTitle(blog.title, settings.siteName || 'Ujjain Puja'),
      fallbackMetaDescription: buildFallbackDescription(blog.excerpt || blog.content || ''),
      customMetaTitle: blog.seo?.metaTitle || '',
      customMetaDescription: blog.seo?.metaDescription || '',
      customCanonicalUrl: blog.seo?.canonicalUrl || '',
      content: `${blog.excerpt || ''} ${blog.content || ''}`,
      faqs: blog.faqs || [],
      pageType: 'BLOG',
      sourceType: 'MONGODB_BLOG',
      sourceId: String(blog._id),
      slug: blog.slug,
      contentStatus: blog.status === 'PUBLISHED' ? 'PUBLISHED' : blog.status === 'DRAFT' ? 'DRAFT' : 'UNPUBLISHED',
      noIndex: Boolean(blog.seo?.noIndex),
      noFollow: Boolean(blog.seo?.noFollow),
      schemaTypes: ['BlogPosting'],
      imageUrl: blog.featuredImage || '',
      imageAlt: blog.featuredImageAltText || '',
      lastModifiedAt: blog.updatedAt || blog.publishedAt,
    });
    await logHistory({
      actionType: 'SEO_SYNC',
      affectedUrl: updated.url,
      path: updated.path,
      internalStatus: 'SUCCESS',
      providerResponse: 'Single Blog URL synchronized.',
      initiatedBy,
      adminId,
    });
    return updated.toJSON();
  }

  // Default refresh for static or category pages
  await syncAllWebsiteUrls({ initiatedBy, adminId });
  const refreshed = await WebsiteUrl.findById(doc._id);
  return refreshed ? refreshed.toJSON() : doc.toJSON();
}

/**
 * Automatic event-driven change detection hook invoked by content controllers.
 * Safe non-throwing design so content writes are never blocked by SEO bookkeeping.
 */
export async function emitContentChange({
  entityType,
  entityId = '',
  eventType,
  affectedPath = '',
  summary = '',
  adminId = null,
}) {
  try {
    const settings = await getOrCreateSeoSettings();
    const auto = settings.automation || {};
    const shouldQueue = Boolean(auto.autoSyncEnabled !== false);
    const normPath = affectedPath ? normalizeRoutePath(affectedPath) : '';

    await WebsiteChangeLog.create({
      entityType,
      entityId: String(entityId || ''),
      eventType,
      affectedPath: normPath,
      summary: String(summary || '').slice(0, 500),
      autoSyncQueued: shouldQueue,
      adminId: adminId || null,
    });

    if (!shouldQueue) {
      return { logged: true, queued: false };
    }

    const maxAttempts = Number(auto.maxJobRetries ?? 3);

    await enqueueDeduplicatedJob({
      jobType: 'SYNC_ALL',
      dedupeKey: `SYNC_ALL:${entityType}`,
      payload: { entityType, entityId: String(entityId || ''), affectedPath: normPath },
      priority: 6,
      maxAttempts,
      initiatedBy: 'AUTOMATIC',
      adminId,
    });

    if (auto.autoSitemapEnabled !== false) {
      await enqueueDeduplicatedJob({
        jobType: 'REGENERATE_SITEMAP',
        dedupeKey: 'REGENERATE_SITEMAP',
        payload: { reason: `${entityType}:${eventType}` },
        priority: 5,
        maxAttempts,
        initiatedBy: 'AUTOMATIC',
        adminId,
      });
    }

    if (auto.autoSubmitOnPublish && ['PUBLISHED', 'CREATED', 'UPDATED', 'SLUG_CHANGED'].includes(eventType)) {
      await enqueueDeduplicatedJob({
        jobType: 'SUBMIT_SITEMAP',
        dedupeKey: 'SUBMIT_SITEMAP:AUTO',
        payload: { provider: 'ALL' },
        priority: 4,
        maxAttempts,
        initiatedBy: 'AUTOMATIC',
        adminId,
      });

      // Also queue IndexNow submission for instant indexing
      await enqueueDeduplicatedJob({
        jobType: 'SUBMIT_INDEXNOW',
        dedupeKey: 'SUBMIT_INDEXNOW:AUTO',
        payload: { affectedPath: normPath },
        priority: 3,
        maxAttempts,
        initiatedBy: 'AUTOMATIC',
        adminId,
      });
    }

    if (auto.autoAuditEnabled) {
      await enqueueDeduplicatedJob({
        jobType: 'RUN_AUDIT',
        dedupeKey: 'RUN_AUDIT:AUTO',
        payload: { scope: normPath ? 'SINGLE' : 'FULL', targetPaths: normPath ? [normPath] : [] },
        priority: 3,
        maxAttempts,
        initiatedBy: 'AUTOMATIC',
        adminId,
      });
    }

    return { logged: true, queued: true };
  } catch (err) {
    console.warn('[SEO_AUTO] emitContentChange warning:', err.message);
    return { logged: false, queued: false };
  }
}

/**
 * Persistent SEO audit across WebsiteUrl registry.
 */
export async function runPersistentWebsiteAudit({
  scope = 'FULL',
  targetPaths = [],
  initiatedBy = 'ADMIN',
  adminId = null,
} = {}) {
  const settings = await getOrCreateSeoSettings();
  const baseUrl = resolveSiteBaseUrl(settings);

  const filter = scope === 'FULL'
    ? { contentStatus: { $ne: 'DELETED' } }
    : { path: { $in: targetPaths.map((p) => normalizeRoutePath(p)) } };

  let records = await WebsiteUrl.find(filter);
  if (records.length === 0 && scope === 'FULL') {
    await syncAllWebsiteUrls({ initiatedBy, adminId });
    records = await WebsiteUrl.find(filter);
  }

  const issues = [];
  const titleMap = new Map();
  const descMap = new Map();

  let missingCanonicalsCount = 0;
  let missingAltTextCount = 0;
  let missingSchemaCount = 0;

  for (const rec of records) {
    const urlIssues = [];

    if (rec.contentStatus !== 'PUBLISHED' && rec.includeInSitemap) {
      const code = 'UNPUBLISHED_IN_SITEMAP';
      issues.push({
        url: rec.url,
        path: rec.path,
        code,
        severity: computeAuditSeverity(code),
        message: 'Unpublished or draft page is currently marked for sitemap inclusion.',
        suggestedFix: 'Exclude this URL from the XML sitemap until it is published.',
        status: 'OPEN',
      });
      urlIssues.push('Unpublished page in sitemap');
    }

    if (rec.noIndex && ['/', '/pujas', '/kundli-making', '/taxi-booking', '/cab-booking', '/blog'].includes(rec.path)) {
      const code = 'NOINDEX_ON_KEY_PAGE';
      issues.push({
        url: rec.url,
        path: rec.path,
        code,
        severity: computeAuditSeverity(code),
        message: 'Key public landing page has noindex enabled.',
        suggestedFix: 'Enable indexing for this primary public page unless intentionally hidden.',
        status: 'OPEN',
      });
      urlIssues.push('Key page marked noindex');
    }

    if (rec.contentStatus === 'PUBLISHED' && !rec.noIndex) {
      const title = String(rec.metaTitle || '').trim();
      const desc = String(rec.metaDescription || '').trim();
      const canonical = String(rec.canonicalUrl || '').trim();

      if (!title) {
        issues.push({
          url: rec.url,
          path: rec.path,
          code: 'MISSING_TITLE',
          severity: computeAuditSeverity('MISSING_TITLE'),
          message: 'Missing meta title.',
          suggestedFix: 'Add a concise, descriptive title (30–65 characters).',
          status: 'OPEN',
        });
        urlIssues.push('Missing meta title');
      } else {
        if (title.length > 70) {
          issues.push({
            url: rec.url,
            path: rec.path,
            code: 'LONG_TITLE',
            severity: computeAuditSeverity('LONG_TITLE'),
            message: `Meta title is ${title.length} chars (target 30–65).`,
            suggestedFix: 'Trim the title to avoid truncation in search snippets.',
            status: 'OPEN',
          });
          urlIssues.push(`Long title (${title.length} chars)`);
        }
        const key = title.toLowerCase();
        titleMap.set(key, [...(titleMap.get(key) || []), rec]);
      }

      if (!desc) {
        issues.push({
          url: rec.url,
          path: rec.path,
          code: 'MISSING_DESCRIPTION',
          severity: computeAuditSeverity('MISSING_DESCRIPTION'),
          message: 'Missing meta description.',
          suggestedFix: 'Write a factual 70–160 character description summarizing the page.',
          status: 'OPEN',
        });
        urlIssues.push('Missing meta description');
      } else {
        if (desc.length < 70 || desc.length > 170) {
          issues.push({
            url: rec.url,
            path: rec.path,
            code: 'DESCRIPTION_LENGTH',
            severity: computeAuditSeverity('DESCRIPTION_LENGTH'),
            message: `Meta description is ${desc.length} chars (target 70–160).`,
            suggestedFix: 'Adjust description length between 70 and 160 characters.',
            status: 'OPEN',
          });
          urlIssues.push(`Description length (${desc.length} chars)`);
        }
        const key = desc.toLowerCase();
        descMap.set(key, [...(descMap.get(key) || []), rec]);
      }

      if (!canonical) {
        missingCanonicalsCount += 1;
        issues.push({
          url: rec.url,
          path: rec.path,
          code: 'MISSING_CANONICAL',
          severity: computeAuditSeverity('MISSING_CANONICAL'),
          message: 'Missing canonical URL.',
          suggestedFix: 'Assign the preferred absolute canonical URL.',
          status: 'OPEN',
        });
        urlIssues.push('Missing canonical URL');
      } else if (!isValidSafeSeoUrl(canonical, { allowRelative: false })) {
        issues.push({
          url: rec.url,
          path: rec.path,
          code: 'INVALID_CANONICAL',
          severity: computeAuditSeverity('INVALID_CANONICAL'),
          message: 'Invalid canonical URL format.',
          suggestedFix: 'Use a valid https:// canonical URL.',
          status: 'OPEN',
        });
        urlIssues.push('Invalid canonical URL');
      }

      if (rec.imageUrl && !String(rec.imageAlt || '').trim()) {
        missingAltTextCount += 1;
        issues.push({
          url: rec.url,
          path: rec.path,
          code: 'MISSING_ALT_TEXT',
          severity: computeAuditSeverity('MISSING_ALT_TEXT'),
          message: 'Primary image is missing descriptive alt text.',
          suggestedFix: 'Add accurate, concise alt text describing the image.',
          status: 'OPEN',
        });
        urlIssues.push('Missing image alt text');
      }

      if (!Array.isArray(rec.schemaTypes) || rec.schemaTypes.length === 0) {
        missingSchemaCount += 1;
        issues.push({
          url: rec.url,
          path: rec.path,
          code: 'MISSING_SCHEMA',
          severity: computeAuditSeverity('MISSING_SCHEMA'),
          message: 'No structured data schema type assigned.',
          suggestedFix: 'Assign an appropriate schema type (Service, BlogPosting, CollectionPage, or WebPage).',
          status: 'OPEN',
        });
        urlIssues.push('Missing schema type');
      }
    }

    rec.seoIssues = urlIssues;
    rec.seoStatus =
      rec.noIndex || rec.contentStatus !== 'PUBLISHED'
        ? 'EXCLUDED'
        : !rec.metaTitle || !rec.metaDescription
          ? 'MISSING_SEO'
          : urlIssues.length > 0
            ? 'NEEDS_ATTENTION'
            : 'OPTIMAL';
    rec.lastAuditedAt = new Date();
    await rec.save();
  }

  let duplicateTitlesCount = 0;
  for (const [val, group] of titleMap.entries()) {
    if (group.length > 1) {
      duplicateTitlesCount += 1;
      issues.push({
        url: group[0].url,
        path: group.map((g) => g.path).join(', '),
        code: 'DUPLICATE_TITLE',
        severity: computeAuditSeverity('DUPLICATE_TITLE'),
        message: `Duplicate meta title "${truncateText(val, 55)}" across ${group.length} pages.`,
        suggestedFix: 'Give each page a unique, descriptive meta title.',
        status: 'OPEN',
      });
    }
  }

  let duplicateDescriptionsCount = 0;
  for (const [val, group] of descMap.entries()) {
    if (group.length > 1) {
      duplicateDescriptionsCount += 1;
      issues.push({
        url: group[0].url,
        path: group.map((g) => g.path).join(', '),
        code: 'DUPLICATE_DESCRIPTION',
        severity: computeAuditSeverity('DUPLICATE_DESCRIPTION'),
        message: `Duplicate meta description "${truncateText(val, 55)}" across ${group.length} pages.`,
        suggestedFix: 'Write unique descriptions reflecting each page’s specific content.',
        status: 'OPEN',
      });
    }
  }

  const summary = {
    urlsChecked: records.length,
    criticalCount: issues.filter((i) => i.severity === 'CRITICAL').length,
    highCount: issues.filter((i) => i.severity === 'HIGH').length,
    mediumCount: issues.filter((i) => i.severity === 'MEDIUM').length,
    lowCount: issues.filter((i) => i.severity === 'LOW').length,
    duplicateTitlesCount,
    duplicateDescriptionsCount,
    missingCanonicalsCount,
    missingAltTextCount,
    missingSchemaCount,
  };

  const auditDoc = await SeoAudit.create({
    scope,
    targetPaths: scope === 'FULL' ? [] : targetPaths,
    summary,
    issues,
    initiatedBy,
    adminId: adminId || null,
    completedAt: new Date(),
  });

  if (scope === 'FULL') {
    settings.lastFullAuditAt = new Date();
    await settings.save();
  }

  await logHistory({
    actionType: 'AUDIT_RUN',
    affectedUrl: baseUrl,
    path: scope === 'SINGLE' && targetPaths[0] ? targetPaths[0] : '/',
    provider: 'INTERNAL',
    operation: `AUDIT_${scope}`,
    internalStatus: 'SUCCESS',
    providerResponse: `Checked ${summary.urlsChecked} URLs (${summary.criticalCount} critical, ${summary.highCount} high, ${summary.mediumCount} medium).`,
    initiatedBy,
    adminId,
  });

  return auditDoc.toJSON();
}

/**
 * Honest single URL indexing/inspection action.
 * NEVER marks a URL as INDEXED_VERIFIED solely because it was submitted!
 */
export async function submitSingleUrlForIndexing({
  urlId,
  path,
  provider = 'BING_WEBMASTER',
  action = 'SUBMIT',
  initiatedBy = 'ADMIN',
  adminId = null,
}) {
  const doc = urlId && mongoose.isValidObjectId(urlId)
    ? await WebsiteUrl.findById(urlId)
    : path
      ? await WebsiteUrl.findOne({ path: normalizeRoutePath(path) })
      : null;

  if (!doc) {
    throw new Error('Website URL record not found. Run Sync All URLs first.');
  }

  const settings = await getOrCreateSeoSettings();
  const normalizedAction = String(action || 'SUBMIT').toUpperCase();
  const normalizedProvider = String(provider || 'BING_WEBMASTER').toUpperCase();

  let result;
  let actionType = normalizedAction === 'REINDEX' ? 'URL_REINDEX' : normalizedAction === 'INSPECT' ? 'URL_INSPECT' : 'URL_SUBMIT';

  if (normalizedProvider === 'GOOGLE_SEARCH_CONSOLE') {
    if (normalizedAction === 'INSPECT') {
      result = await inspectUrlInGsc({ settings, url: doc.url });
      if (result.verifiedIndexed) {
        doc.externalIndexingStatus = 'INDEXED_VERIFIED';
      } else if (result.ok) {
        doc.externalIndexingStatus = 'PENDING';
      }
    } else {
      result = requestGscDirectIndexing();
    }
  } else if (normalizedProvider === 'BING_WEBMASTER') {
    result = await submitUrlToBing({ settings, url: doc.url });
    if (result.ok) {
      // Submitted != Indexed!
      doc.externalIndexingStatus = 'SUBMITTED';
      doc.lastSubmittedAt = new Date();
      settings.lastIndexingSubmittedAt = new Date();
      await settings.save();
    } else if (result.externalStatus === 'NOT_CONNECTED') {
      // Keep status honest
      doc.externalIndexingStatus = doc.externalIndexingStatus === 'INDEXED_VERIFIED' ? 'INDEXED_VERIFIED' : 'NOT_VERIFIED';
    } else {
      doc.externalIndexingStatus = 'FAILED';
    }
  } else {
    throw new Error(`Unsupported provider: ${normalizedProvider}`);
  }

  doc.lastIndexingProvider = result.provider;
  doc.lastIndexingResponse = String(result.error || result.response || '').slice(0, 1000);
  await doc.save();

  await logHistory({
    actionType,
    affectedUrl: doc.url,
    path: doc.path,
    provider: result.provider,
    operation: result.operation,
    internalStatus: result.internalStatus,
    externalStatus: result.externalStatus,
    httpStatus: result.httpStatus,
    providerResponse: result.response,
    errorMessage: result.error,
    initiatedBy,
    adminId,
  });

  return {
    url: doc.toJSON(),
    result,
  };
}

export async function submitSitemapToProviders({
  provider = 'ALL',
  initiatedBy = 'ADMIN',
  adminId = null,
} = {}) {
  const settings = await getOrCreateSeoSettings();
  const baseUrl = resolveSiteBaseUrl(settings);
  const sitemapXml = await generateSitemapXml();

  if (!sitemapXml.includes('<urlset')) {
    throw new Error('Generated sitemap XML failed validation.');
  }

  settings.lastSitemapGeneratedAt = new Date();
  await settings.save();

  const sitemapUrl = `${baseUrl}/sitemap.xml`;
  const targets =
    provider === 'ALL'
      ? ['GOOGLE_SEARCH_CONSOLE', 'BING_WEBMASTER']
      : [String(provider || '').toUpperCase()];

  const results = [];
  let anySubmitted = false;

  for (const target of targets) {
    const res =
      target === 'GOOGLE_SEARCH_CONSOLE'
        ? await submitSitemapToGsc({ settings, sitemapUrl })
        : await submitSitemapToBing({ settings, sitemapUrl });

    if (res.ok) anySubmitted = true;
    results.push(res);

    await logHistory({
      actionType: 'SITEMAP_SUBMIT',
      affectedUrl: sitemapUrl,
      path: '/sitemap.xml',
      provider: res.provider,
      operation: 'SUBMIT_SITEMAP',
      internalStatus: res.internalStatus,
      externalStatus: res.externalStatus,
      httpStatus: res.httpStatus,
      providerResponse: res.response,
      errorMessage: res.error,
      initiatedBy,
      adminId,
    });
  }

  if (anySubmitted) {
    settings.lastIndexingSubmittedAt = new Date();
    await settings.save();
  }

  return { sitemapUrl, results };
}

export async function bulkIndexUrls({
  urlIds = [],
  provider = 'BING_WEBMASTER',
  action = 'SUBMIT',
  adminId = null,
}) {
  const validIds = urlIds.filter((id) => mongoose.isValidObjectId(id));
  const settings = await getOrCreateSeoSettings();
  const maxBatch = Math.min(Number(settings.automation?.jobBatchSize || 10), 50);
  const maxAttempts = Number(settings.automation?.maxJobRetries ?? 3);

  const selected = await WebsiteUrl.find({ _id: { $in: validIds } }).limit(maxBatch);
  const jobs = [];
  let deduplicatedCount = 0;

  for (const doc of selected) {
    const jobType = provider === 'GOOGLE_SEARCH_CONSOLE' ? 'INSPECT_URL_GSC' : 'SUBMIT_URL_BING';
    const outcome = await enqueueDeduplicatedJob({
      jobType,
      dedupeKey: `${jobType}:${doc.path}`,
      payload: { urlId: String(doc._id), path: doc.path, action },
      priority: 7,
      maxAttempts,
      initiatedBy: 'ADMIN',
      adminId,
    });
    if (outcome.deduplicated) deduplicatedCount += 1;
    jobs.push(outcome.job);
  }

  return {
    requestedCount: validIds.length,
    queuedCount: jobs.length - deduplicatedCount,
    deduplicatedCount,
    jobs,
  };
}

export async function getWebsiteSeoDashboardSummary() {
  const [settings, urls, lastAudit, jobCounts, recentChanges] = await Promise.all([
    getOrCreateSeoSettings(),
    WebsiteUrl.find({}).lean(),
    SeoAudit.findOne({}).sort({ createdAt: -1 }).lean(),
    IndexingJob.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    WebsiteChangeLog.find({}).sort({ createdAt: -1 }).limit(8).lean(),
  ]);

  const nonDeleted = urls.filter((u) => u.contentStatus !== 'DELETED');
  const published = nonDeleted.filter((u) => u.contentStatus === 'PUBLISHED');
  const indexable = published.filter((u) => u.indexable && !u.noIndex);

  const jobMap = {};
  for (const row of jobCounts) {
    jobMap[row._id] = row.count;
  }

  const avgAeo = indexable.length > 0
    ? Math.round(indexable.reduce((acc, u) => acc + (u.aeoScore || 0), 0) / indexable.length)
    : 0;
  const avgGeo = indexable.length > 0
    ? Math.round(indexable.reduce((acc, u) => acc + (u.geoScore || 0), 0) / indexable.length)
    : 0;

  return {
    counts: {
      totalUrls: nonDeleted.length,
      publishedUrls: published.length,
      indexableUrls: indexable.length,
      inSitemapUrls: nonDeleted.filter((u) => u.includeInSitemap).length,
      excludedUrls: nonDeleted.filter((u) => !u.includeInSitemap || u.noIndex || u.contentStatus !== 'PUBLISHED').length,
      noindexUrls: nonDeleted.filter((u) => u.noIndex).length,
      submittedUrls: nonDeleted.filter((u) => u.externalIndexingStatus === 'SUBMITTED').length,
      verifiedIndexedUrls: nonDeleted.filter((u) => u.externalIndexingStatus === 'INDEXED_VERIFIED').length,
      pendingUrls: nonDeleted.filter((u) => u.externalIndexingStatus === 'PENDING').length,
      failedUrls: nonDeleted.filter((u) => u.externalIndexingStatus === 'FAILED').length,
      notVerifiedUrls: nonDeleted.filter((u) => u.externalIndexingStatus === 'NOT_VERIFIED').length,
      missingSeoUrls: published.filter((u) => u.seoStatus === 'MISSING_SEO').length,
      needsAttentionUrls: published.filter((u) => u.seoStatus === 'NEEDS_ATTENTION').length,
      optimalSeoUrls: published.filter((u) => u.seoStatus === 'OPTIMAL').length,
      missingAltTextUrls: published.filter((u) => u.imageUrl && !String(u.imageAlt || '').trim()).length,
      missingSchemaUrls: published.filter((u) => !Array.isArray(u.schemaTypes) || u.schemaTypes.length === 0).length,
      missingCanonicalsUrls: published.filter((u) => !u.canonicalUrl).length,
      duplicateTitlesCount: lastAudit?.summary?.duplicateTitlesCount || 0,
      duplicateDescriptionsCount: lastAudit?.summary?.duplicateDescriptionsCount || 0,
      deletedTrackedUrls: urls.filter((u) => u.contentStatus === 'DELETED').length,
    },
    scores: {
      averageAeoScore: avgAeo,
      averageGeoScore: avgGeo,
    },
    timestamps: {
      lastFullSyncAt: settings.lastFullSyncAt,
      lastSitemapGeneratedAt: settings.lastSitemapGeneratedAt,
      lastLlmsSyncAt: settings.lastLlmsSyncAt,
      lastFullAuditAt: settings.lastFullAuditAt,
      lastIndexingSubmittedAt: settings.lastIndexingSubmittedAt,
      lastBuildSyncAt: settings.lastBuildSyncAt,
    },
    jobs: {
      pending: jobMap.PENDING || 0,
      processing: jobMap.PROCESSING || 0,
      completed: jobMap.COMPLETED || 0,
      failed: jobMap.FAILED || 0,
    },
    providers: getProvidersStatus(settings),
    automation: settings.automation || {},
    recentChanges,
    lastAuditSummary: lastAudit?.summary || null,
    honestyNotice:
      'Submitted URLs are never counted as indexed. Verified Indexed reflects only URLs confirmed by Google Search Console URL Inspection API.',
  };
}

export async function getAeoGeoOverview() {
  const urls = await WebsiteUrl.find({ contentStatus: 'PUBLISHED', noIndex: false })
    .select('path url title pageType aeoScore aeoRecommendations geoScore geoServiceAreas geoRecommendations lastSyncedAt')
    .sort({ aeoScore: 1, geoScore: 1 })
    .lean();

  const count = urls.length;
  const averageAeoScore = count > 0 ? Math.round(urls.reduce((s, u) => s + (u.aeoScore || 0), 0) / count) : 0;
  const averageGeoScore = count > 0 ? Math.round(urls.reduce((s, u) => s + (u.geoScore || 0), 0) / count) : 0;

  return {
    totalEvaluated: count,
    averageAeoScore,
    averageGeoScore,
    pages: urls,
  };
}
