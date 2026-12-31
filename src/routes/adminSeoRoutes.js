import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  createAdminRedirect,
  deleteAdminRedirect,
  getAeoGeoStatus,
  getAdminSeoAudit,
  getAdminSeoSettings,
  getSearchEngineProviders,
  getWebsiteSeoDashboard,
  getWebsiteUrlDetails,
  listAdminRedirects,
  listIndexingHistory,
  listIndexingJobs,
  listSeoAudits,
  listWebsiteChangeLogs,
  listWebsiteUrls,
  patchWebsiteUrlRecord,
  triggerBuildSync,
  triggerBulkIndex,
  triggerIndexSingleUrl,
  triggerProcessJobsNow,
  triggerRefreshAeoGeo,
  triggerRegenerateSitemap,
  triggerReindexSingleUrl,
  triggerRetryFailedJobs,
  triggerRetryJob,
  triggerRunAudit,
  triggerSubmitSitemap,
  triggerSyncAllUrls,
  triggerSyncLlms,
  triggerSyncSingleUrl,
  updateAdminSeoSettings,
} from '../controllers/seoController.js';
import {
  buildSyncSchema,
  bulkIndexSchema,
  createRedirectSchema,
  indexUrlSchema,
  patchWebsiteUrlSchema,
  runAuditSchema,
  submitSitemapSchema,
  updateSeoSettingsSchema,
} from '../validators/seoValidators.js';

const router = Router();

const manualActionLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many manual SEO/indexing triggers. Please wait a minute.' },
});

router.use(authenticate, authorize('ADMIN'));

// Existing SEO settings, legacy audit & redirect management
router.get('/settings', getAdminSeoSettings);
router.put('/settings', validate(updateSeoSettingsSchema), updateAdminSeoSettings);
router.get('/audit', getAdminSeoAudit);
router.get('/redirects', listAdminRedirects);
router.post('/redirects', validate(createRedirectSchema), createAdminRedirect);
router.delete('/redirects/:id', deleteAdminRedirect);

// Dynamic Website SEO, Indexing, AEO/GEO & Automation Management
router.get('/dashboard', getWebsiteSeoDashboard);
router.get('/urls', listWebsiteUrls);
router.get('/urls/:id', getWebsiteUrlDetails);
router.patch('/urls/:id', validate(patchWebsiteUrlSchema), patchWebsiteUrlRecord);
router.post('/urls/sync', manualActionLimiter, triggerSyncAllUrls);
router.post('/urls/:id/sync', manualActionLimiter, triggerSyncSingleUrl);

router.post('/index', manualActionLimiter, validate(indexUrlSchema), triggerIndexSingleUrl);
router.post('/reindex', manualActionLimiter, validate(indexUrlSchema), triggerReindexSingleUrl);
router.post('/bulk-index', manualActionLimiter, validate(bulkIndexSchema), triggerBulkIndex);

router.post('/sitemap/regenerate', manualActionLimiter, triggerRegenerateSitemap);
router.post('/sitemap/submit', manualActionLimiter, validate(submitSitemapSchema), triggerSubmitSitemap);
router.post('/llms/sync', manualActionLimiter, triggerSyncLlms);

router.get('/aeo-geo', getAeoGeoStatus);
router.post('/aeo-geo/refresh', manualActionLimiter, triggerRefreshAeoGeo);

router.post('/audit', manualActionLimiter, validate(runAuditSchema), triggerRunAudit);
router.get('/audits', listSeoAudits);

router.get('/jobs', listIndexingJobs);
router.post('/jobs/process', manualActionLimiter, triggerProcessJobsNow);
router.post('/jobs/retry-failed', manualActionLimiter, triggerRetryFailedJobs);
router.post('/jobs/:id/retry', manualActionLimiter, triggerRetryJob);

router.get('/history', listIndexingHistory);
router.get('/changes', listWebsiteChangeLogs);
router.get('/providers', getSearchEngineProviders);
router.post('/build-sync', manualActionLimiter, validate(buildSyncSchema), triggerBuildSync);

export default router;
