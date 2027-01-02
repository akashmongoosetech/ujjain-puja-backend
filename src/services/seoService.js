import { SeoSetting } from '../models/SeoSetting.js';
import { Category } from '../models/Category.js';
import { SlugRedirect } from '../models/SlugRedirect.js';
import { Puja } from '../models/Puja.js';
import { Blog } from '../models/Blog.js';
import { GalleryItem } from '../models/GalleryItem.js';
import { GalleryCategory } from '../models/GalleryCategory.js';
import { Testimonial } from '../models/Testimonial.js';
import { env } from '../config/env.js';
import {
  DEFAULT_SITE_URL,
  STATIC_INDEXABLE_ROUTES,
  buildBlogRssXml,
  buildImageSitemapXml,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapXml,
  isValidSafeSeoUrl,
  normalizeBaseUrl,
  normalizeCanonicalUrl,
  normalizeRoutePath,
  runInternalSeoAuditChecks,
  analyzeKeywordDensity,
  extractKeywordSuggestions,
  generateKeywordSuggestions,
  getRelevantKeywordClusters,
  validateKeywordStrategy,
  SPIRITUAL_KEYWORD_CLUSTERS,
} from './seoRules.js';
import { sanitizePlainText, normalizeCommaList } from '../utils/htmlSanitizer.js';

export function resolveSiteBaseUrl(settingsDoc = null) {
  const configured = settingsDoc?.siteUrl || env.siteUrl || env.allowedOrigins[0] || env.frontendUrl || DEFAULT_SITE_URL;
  return normalizeBaseUrl(configured, DEFAULT_SITE_URL);
}

export async function getOrCreateSeoSettings() {
  let doc = await SeoSetting.findOne({ key: 'default' });
  if (!doc) {
    doc = await SeoSetting.create({
      key: 'default',
      siteName: 'Ujjain Puja',
      siteUrl: normalizeBaseUrl(env.siteUrl || env.allowedOrigins[0] || env.frontendUrl || DEFAULT_SITE_URL),
    });
  }
  return doc;
}

export async function getPublicSeoBundle() {
  const settings = await getOrCreateSeoSettings();
  const baseUrl = resolveSiteBaseUrl(settings);
  return {
    siteName: settings.siteName,
    siteUrl: baseUrl,
    defaultTitleSuffix: settings.defaultTitleSuffix,
    defaultDescription: settings.defaultDescription,
    defaultOgImage: settings.defaultOgImage,
    twitterHandle: settings.twitterHandle,
    locale: settings.locale,
    contactPhone: settings.contactPhone,
    contactEmail: settings.contactEmail,
    verifiedStreetAddress: settings.verifiedStreetAddress,
    verifiedPostalCode: settings.verifiedPostalCode,
    serviceAreas: settings.serviceAreas || ['Ujjain', 'Indore', 'Nalkheda', 'Omkareshwar'],
    pageOverrides: (settings.pageOverrides || []).map((ov) => ({
      path: normalizeRoutePath(ov.path),
      label: ov.label || '',
      metaTitle: ov.metaTitle || '',
      metaDescription: ov.metaDescription || '',
      focusKeyword: ov.focusKeyword || '',
      secondaryKeywords: Array.isArray(ov.secondaryKeywords) ? ov.secondaryKeywords : [],
      canonicalUrl: ov.canonicalUrl || '',
      ogTitle: ov.ogTitle || '',
      ogDescription: ov.ogDescription || '',
      ogImageUrl: ov.ogImageUrl || '',
      twitterTitle: ov.twitterTitle || '',
      twitterDescription: ov.twitterDescription || '',
      twitterImageUrl: ov.twitterImageUrl || '',
      schemaType: ov.schemaType || 'WebPage',
      noIndex: Boolean(ov.noIndex),
      noFollow: Boolean(ov.noFollow),
    })),
    updatedAt: settings.updatedAt,
  };
}

export async function generateSitemapXml() {
  const [settings, pujas, blogs, categories] = await Promise.all([
    getOrCreateSeoSettings(),
    Puja.find({ isActive: { $ne: false } }).select('slug updatedAt seo isActive').lean(),
    Blog.find({ status: 'PUBLISHED' }).select('slug updatedAt publishedAt seo status').lean(),
    Category.find({ isActive: { $ne: false } }).select('slug updatedAt').lean(),
  ]);

  const baseUrl = resolveSiteBaseUrl(settings);
  const overrideMap = new Map(
    (settings.pageOverrides || []).map((ov) => [normalizeRoutePath(ov.path), ov])
  );

  const entries = [];

  for (const route of STATIC_INDEXABLE_ROUTES) {
    const ov = overrideMap.get(route.path);
    if (ov?.noIndex) continue;
    entries.push({
      loc: normalizeCanonicalUrl(ov?.canonicalUrl || route.path, baseUrl, route.path),
      changefreq: route.changefreq,
      priority: route.priority,
      lastmod: settings.updatedAt,
    });
  }

  for (const category of categories) {
    if (!category.slug) continue;
    const p = `/puja-categories/${encodeURIComponent(category.slug)}`;
    entries.push({
      loc: normalizeCanonicalUrl(p, baseUrl, p),
      lastmod: category.updatedAt,
      changefreq: 'monthly',
      priority: 0.7,
    });
  }

  for (const puja of pujas) {
    if (!puja.slug || puja.seo?.noIndex) continue;
    const p = `/pujas/${encodeURIComponent(puja.slug)}`;
    entries.push({
      loc: normalizeCanonicalUrl(puja.seo?.canonicalUrl || p, baseUrl, p),
      lastmod: puja.updatedAt,
      changefreq: 'weekly',
      priority: 0.85,
    });
  }

  for (const blog of blogs) {
    if (!blog.slug || blog.seo?.noIndex) continue;
    const p = `/blog/${encodeURIComponent(blog.slug)}`;
    entries.push({
      loc: normalizeCanonicalUrl(blog.seo?.canonicalUrl || p, baseUrl, p),
      lastmod: blog.updatedAt || blog.publishedAt,
      changefreq: 'monthly',
      priority: 0.75,
    });
  }

  return buildSitemapXml(entries, baseUrl);
}

export async function generateRobotsTxt() {
  const settings = await getOrCreateSeoSettings();
  const baseUrl = resolveSiteBaseUrl(settings);
  return buildRobotsTxt({
    baseUrl,
    extraRules: settings.robotsTxtExtra || '',
  });
}

export async function generateLlmsTxt() {
  const [settings, pujas, blogs] = await Promise.all([
    getOrCreateSeoSettings(),
    Puja.find({ isActive: { $ne: false } }).select('name slug shortDescription isActive').sort({ popularity: -1 }).limit(24).lean(),
    Blog.find({ status: 'PUBLISHED' }).select('title slug excerpt status publishedAt').sort({ publishedAt: -1 }).limit(15).lean(),
  ]);

  const baseUrl = resolveSiteBaseUrl(settings);
  return buildLlmsTxt({
    siteName: settings.siteName,
    baseUrl,
    description: settings.llmsTxtIntro || settings.defaultDescription,
    pujas,
    blogs,
    contactEmail: settings.contactEmail,
    contactPhone: settings.contactPhone,
    serviceAreas: settings.serviceAreas || [],
  });
}

/**
 * Full llms index (experimental convention): same verified content as
 * llms.txt but without the listing caps. Generated from the same DB
 * sources, so it cannot drift from the standard file's facts.
 */
export async function generateLlmsFullTxt() {
  const [settings, pujas, blogs] = await Promise.all([
    getOrCreateSeoSettings(),
    Puja.find({ isActive: { $ne: false } }).select('name slug shortDescription isActive').sort({ popularity: -1 }).lean(),
    Blog.find({ status: 'PUBLISHED' }).select('title slug excerpt status publishedAt').sort({ publishedAt: -1 }).lean(),
  ]);

  const baseUrl = resolveSiteBaseUrl(settings);
  return buildLlmsTxt({
    siteName: settings.siteName,
    baseUrl,
    description: settings.llmsTxtIntro || settings.defaultDescription,
    pujas,
    blogs,
    contactEmail: settings.contactEmail,
    contactPhone: settings.contactPhone,
    serviceAreas: settings.serviceAreas || [],
    maxPujas: 500,
    maxBlogs: 200,
    variant: 'full',
  });
}

export async function generateBlogRssXml() {
  const [settings, blogs] = await Promise.all([
    getOrCreateSeoSettings(),
    Blog.find({ status: 'PUBLISHED' }).select('title slug excerpt seo status publishedAt createdAt').sort({ publishedAt: -1 }).limit(30).lean(),
  ]);
  const baseUrl = resolveSiteBaseUrl(settings);
  return buildBlogRssXml({
    siteName: settings.siteName,
    baseUrl,
    blogs,
  });
}

export async function generateImageSitemapXml() {
  const [settings, pujas, galleries, galleryCategories, testimonials] = await Promise.all([
    getOrCreateSeoSettings(),
    Puja.find({ isActive: { $ne: false } }).select('slug updatedAt seo isActive image imageAlt name').lean(),
    GalleryItem.find({ isActive: true }).select('slug updatedAt title description altText url thumbnailUrl category isFeatured').populate('category', 'name slug isActive').lean(),
    GalleryCategory.find({ isActive: { $ne: false } }).select('slug updatedAt seo name description image imageAlt').lean(),
    Testimonial.find({ status: 'APPROVED', isActive: { $ne: false } }).select('slug updatedAt name content profileImageUrl seo').lean(),
  ]);

  const baseUrl = resolveSiteBaseUrl(settings);
  const entries = [];

  for (const puja of pujas) {
    if (!puja.slug || puja.seo?.noIndex) continue;
    const images = [];
    if (puja.image) {
      images.push({
        url: puja.image,
        title: puja.name,
        caption: puja.imageAlt || puja.shortDescription || '',
        geoLocation: 'Ujjain, Madhya Pradesh, India',
      });
    }
    if (images.length > 0) {
      entries.push({
        loc: `/pujas/${encodeURIComponent(puja.slug)}`,
        lastmod: puja.updatedAt,
        images,
        noIndex: Boolean(puja.seo?.noIndex),
      });
    }
  }

  for (const gallery of galleries) {
    if (!gallery.url) continue;
    if (gallery.category && (!gallery.category.isActive || !gallery.category.slug)) continue;
    const images = [];
    if (gallery.url) {
      images.push({
        url: gallery.url,
        title: gallery.title,
        caption: gallery.description || gallery.altText || '',
        geoLocation: 'Ujjain, Madhya Pradesh, India',
      });
    }
    if (gallery.thumbnailUrl && gallery.thumbnailUrl !== gallery.url) {
      images.push({
        url: gallery.thumbnailUrl,
        title: `${gallery.title} (Thumbnail)`,
        caption: gallery.altText || '',
        geoLocation: 'Ujjain, Madhya Pradesh, India',
      });
    }
    if (images.length > 0) {
      entries.push({
        loc: `/gallery`,
        lastmod: gallery.updatedAt,
        images,
        noIndex: false,
      });
    }
  }

  for (const gc of galleryCategories) {
    if (!gc.slug || gc.seo?.noIndex) continue;
    const images = [];
    if (gc.image) {
      images.push({
        url: gc.image,
        title: gc.name,
        caption: gc.imageAlt || gc.description || '',
        geoLocation: 'Ujjain, Madhya Pradesh, India',
      });
    }
    if (images.length > 0) {
      entries.push({
        loc: `/gallery-categories/${encodeURIComponent(gc.slug)}`,
        lastmod: gc.updatedAt,
        images,
        noIndex: Boolean(gc.seo?.noIndex),
      });
    }
  }

  for (const testimonial of testimonials) {
    if (!testimonial.profileImageUrl) continue;
    if (testimonial.seo?.noIndex) continue;
    const images = [];
    images.push({
      url: testimonial.profileImageUrl,
      title: `${testimonial.name} - Testimonial`,
      caption: testimonial.content?.substring(0, 200) || '',
      geoLocation: testimonial.city ? `${testimonial.city}, ${testimonial.state}, India` : 'Ujjain, Madhya Pradesh, India',
    });
    if (images.length > 0) {
      entries.push({
        loc: `/testimonials/${encodeURIComponent(testimonial.slug || testimonial._id.toString())}`,
        lastmod: testimonial.updatedAt,
        images,
        noIndex: Boolean(testimonial.seo?.noIndex),
      });
    }
  }

  return buildImageSitemapXml(entries, baseUrl);
}

export async function recordSlugRedirect({ entityType, oldSlug, newSlug, targetPath, adminId = null }) {
  const cleanOld = String(oldSlug || '').trim().toLowerCase();
  const cleanNew = String(newSlug || '').trim().toLowerCase();
  if (!cleanOld || !cleanNew || cleanOld === cleanNew) return null;

  // Prevent redirect loop if a slug is renamed back to an older value
  await SlugRedirect.deleteOne({ entityType, oldSlug: cleanNew });

  return SlugRedirect.findOneAndUpdate(
    { entityType, oldSlug: cleanOld },
    {
      $set: {
        newSlug: cleanNew,
        targetPath: normalizeRoutePath(targetPath),
        statusCode: 301,
        createdBy: adminId || null,
      },
    },
    { upsert: true, new: true }
  );
}

export async function resolveSlugRedirect(entityType, slug) {
  const cleanType = String(entityType || '').trim().toUpperCase();
  const cleanSlug = String(slug || '').trim().toLowerCase();
  if (!['PUJA', 'BLOG', 'PAGE'].includes(cleanType) || !cleanSlug) return null;
  return SlugRedirect.findOne({ entityType: cleanType, oldSlug: cleanSlug }).lean();
}

export function sanitizeSeoOverrideInput(raw = {}) {
  const path = normalizeRoutePath(raw.path || '/');
  if (raw.canonicalUrl && !isValidSafeSeoUrl(raw.canonicalUrl, { allowRelative: true })) {
    throw new Error(`Invalid canonical URL for ${path}.`);
  }
  if (raw.ogImageUrl && !isValidSafeSeoUrl(raw.ogImageUrl, { allowRelative: true })) {
    throw new Error(`Invalid OG image URL for ${path}.`);
  }
  if (raw.twitterImageUrl && !isValidSafeSeoUrl(raw.twitterImageUrl, { allowRelative: true })) {
    throw new Error(`Invalid Twitter image URL for ${path}.`);
  }

  return {
    path,
    label: sanitizePlainText(raw.label || '', 120),
    metaTitle: sanitizePlainText(raw.metaTitle || '', 160),
    metaDescription: sanitizePlainText(raw.metaDescription || '', 320),
    focusKeyword: sanitizePlainText(raw.focusKeyword || '', 120),
    secondaryKeywords: normalizeCommaList(raw.secondaryKeywords),
    canonicalUrl: String(raw.canonicalUrl || '').trim(),
    ogTitle: sanitizePlainText(raw.ogTitle || '', 160),
    ogDescription: sanitizePlainText(raw.ogDescription || '', 320),
    ogImageUrl: String(raw.ogImageUrl || '').trim(),
    twitterTitle: sanitizePlainText(raw.twitterTitle || '', 160),
    twitterDescription: sanitizePlainText(raw.twitterDescription || '', 320),
    twitterImageUrl: String(raw.twitterImageUrl || '').trim(),
    schemaType: raw.schemaType || 'WebPage',
    noIndex: Boolean(raw.noIndex),
    noFollow: Boolean(raw.noFollow),
  };
}

export async function runAdminSeoAudit() {
  const [settings, pujas, blogs, redirectsCount] = await Promise.all([
    getOrCreateSeoSettings(),
    Puja.find({}).select('name slug shortDescription image imageAlt isActive seo').lean(),
    Blog.find({}).select('title slug excerpt featuredImage featuredImageAltText status seo').lean(),
    SlugRedirect.countDocuments({}),
  ]);

  const baseUrl = resolveSiteBaseUrl(settings);
  const audit = runInternalSeoAuditChecks({
    baseUrl,
    pageOverrides: settings.pageOverrides || [],
    pujas,
    blogs,
  });

  return {
    ...audit,
    discovery: {
      baseUrl,
      sitemapUrl: `${baseUrl}/sitemap.xml`,
      robotsUrl: `${baseUrl}/robots.txt`,
      llmsUrl: `${baseUrl}/llms.txt`,
      rssUrl: `${baseUrl}/rss.xml`,
      redirectsCount,
    },
  };
}

/**
 * Keyword strategy service functions
 */

export async function analyzeEntityKeywordDensity(entityType, entityId, entityData) {
  const content = entityData.description || entityData.content || entityData.shortDescription || entityData.overview || '';
  const focusKeyword = entityData.seo?.focusKeyword || '';
  const secondaryKeywords = entityData.seo?.secondaryKeywords || [];

  return analyzeKeywordDensity(content, [focusKeyword, ...secondaryKeywords].filter(Boolean));
}

export async function getKeywordSuggestionsForEntity(entityType, entityData, existingKeywords = []) {
  const content = entityData.description || entityData.content || entityData.shortDescription || entityData.overview || '';
  return generateKeywordSuggestions(content, entityType, existingKeywords);
}

export async function validateEntityKeywordStrategy(entityType, entityData) {
  const content = entityData.description || entityData.content || entityData.shortDescription || entityData.overview || '';
  return validateKeywordStrategy(entityData.seo || {}, entityType, content);
}

export async function getAllKeywordClusters() {
  return SPIRITUAL_KEYWORD_CLUSTERS;
}

export async function getRelevantKeywordsForType(contentType, customKeywords = []) {
  return getRelevantKeywordClusters(contentType, customKeywords);
}
