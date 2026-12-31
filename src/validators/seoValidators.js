import { z } from 'zod';
import { SEO_SCHEMA_TYPES, isValidSafeSeoUrl } from '../services/seoRules.js';

const optionalSafeUrl = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => isValidSafeSeoUrl(v, { allowRelative: true }), {
    message: 'Must be a valid http(s) URL or relative path starting with /.',
  })
  .optional()
  .default('');

export const pageOverrideSchema = z.object({
  path: z.string().trim().min(1).max(240),
  label: z.string().trim().max(120).optional().default(''),
  metaTitle: z.string().trim().max(160).optional().default(''),
  metaDescription: z.string().trim().max(320).optional().default(''),
  focusKeyword: z.string().trim().max(120).optional().default(''),
  secondaryKeywords: z.union([z.array(z.string().trim().max(80)), z.string()]).optional().default([]),
  canonicalUrl: optionalSafeUrl,
  ogTitle: z.string().trim().max(160).optional().default(''),
  ogDescription: z.string().trim().max(320).optional().default(''),
  ogImageUrl: optionalSafeUrl,
  twitterTitle: z.string().trim().max(160).optional().default(''),
  twitterDescription: z.string().trim().max(320).optional().default(''),
  twitterImageUrl: optionalSafeUrl,
  schemaType: z.enum(SEO_SCHEMA_TYPES).optional().default('WebPage'),
  noIndex: z.boolean().optional().default(false),
  noFollow: z.boolean().optional().default(false),
});

export const updateSeoSettingsSchema = z.object({
  siteName: z.string().trim().min(1).max(100).optional(),
  siteUrl: optionalSafeUrl,
  defaultTitleSuffix: z.string().trim().max(80).optional(),
  defaultDescription: z.string().trim().max(320).optional(),
  defaultOgImage: optionalSafeUrl,
  twitterHandle: z.string().trim().max(60).optional(),
  locale: z.string().trim().max(20).optional(),
  contactPhone: z.string().trim().max(40).optional(),
  contactEmail: z.string().trim().max(120).optional(),
  verifiedStreetAddress: z.string().trim().max(240).optional(),
  verifiedPostalCode: z.string().trim().max(20).optional(),
  serviceAreas: z.array(z.string().trim().max(80)).optional(),
  robotsTxtExtra: z.string().trim().max(2000).optional(),
  llmsTxtIntro: z.string().trim().max(1000).optional(),
  logoUrl: optionalSafeUrl,
  defaultTitleTemplate: z.string().trim().max(140).optional(),
  gscPropertyUrl: z.string().trim().max(300).optional(),
  bingSiteUrl: z.string().trim().max(300).optional(),
  automation: z
    .object({
      autoSyncEnabled: z.boolean().optional(),
      autoSitemapEnabled: z.boolean().optional(),
      autoAeoGeoEnabled: z.boolean().optional(),
      autoSubmitOnPublish: z.boolean().optional(),
      autoAuditEnabled: z.boolean().optional(),
      jobBatchSize: z.number().int().min(1).max(50).optional(),
      maxJobRetries: z.number().int().min(0).max(10).optional(),
    })
    .optional(),
  pageOverrides: z.array(pageOverrideSchema).optional(),
});

export const createRedirectSchema = z.object({
  entityType: z.enum(['PUJA', 'BLOG', 'PAGE']),
  oldSlug: z
    .string()
    .trim()
    .toLowerCase()
    .min(1)
    .max(260)
    .regex(/^[a-z0-9/_-]+$/, 'Old slug may contain lowercase letters, numbers, hyphens, underscores, and slashes.'),
  newSlug: z.string().trim().toLowerCase().min(1).max(260),
  targetPath: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .refine((v) => v.startsWith('/'), 'Target path must start with /.'),
  statusCode: z.union([z.literal(301), z.literal(302)]).optional().default(301),
});

export const patchWebsiteUrlSchema = z.object({
  metaTitle: z.string().trim().max(200).optional(),
  metaDescription: z.string().trim().max(360).optional(),
  canonicalUrl: optionalSafeUrl,
  includeInSitemap: z.boolean().optional(),
  noIndex: z.boolean().optional(),
  noFollow: z.boolean().optional(),
  imageAlt: z.string().trim().max(300).optional(),
  customSeoProtected: z.boolean().optional(),
});

export const indexUrlSchema = z.object({
  urlId: z.string().trim().optional(),
  path: z.string().trim().max(300).optional(),
  provider: z.enum(['BING_WEBMASTER', 'GOOGLE_SEARCH_CONSOLE']).optional().default('BING_WEBMASTER'),
  action: z.enum(['SUBMIT', 'REINDEX', 'INSPECT']).optional().default('SUBMIT'),
});

export const bulkIndexSchema = z.object({
  urlIds: z.array(z.string().trim().min(1)).min(1).max(50),
  provider: z.enum(['BING_WEBMASTER', 'GOOGLE_SEARCH_CONSOLE']).optional().default('BING_WEBMASTER'),
  action: z.enum(['SUBMIT', 'REINDEX', 'INSPECT']).optional().default('SUBMIT'),
});

export const submitSitemapSchema = z.object({
  provider: z.enum(['ALL', 'GOOGLE_SEARCH_CONSOLE', 'BING_WEBMASTER']).optional().default('ALL'),
});

export const runAuditSchema = z.object({
  scope: z.enum(['FULL', 'SINGLE', 'SELECTED']).optional().default('FULL'),
  targetPaths: z.array(z.string().trim().max(300)).optional().default([]),
});

export const buildSyncSchema = z.object({
  buildVersion: z.string().trim().max(120).optional().default(''),
  routes: z
    .array(
      z.object({
        path: z.string().trim().min(1).max(240),
        label: z.string().trim().max(120).optional().default(''),
      })
    )
    .optional()
    .default([]),
});
