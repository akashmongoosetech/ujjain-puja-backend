import { IndexingJob } from '../models/IndexingJob.js';
import { WebsiteUrl } from '../models/WebsiteUrl.js';
import { env } from '../config/env.js';
import { calculateNextRetryDelayMs } from './aeoGeoRules.js';
import { generateLlmsTxt, generateSitemapXml, getOrCreateSeoSettings, resolveSiteBaseUrl } from './seoService.js';
import { submitUrlsToIndexNow } from './indexingProvidersService.js';

let workerTimer = null;
let isDraining = false;

const STALE_LOCK_MS = 5 * 60 * 1000;

export async function claimNextPendingJob() {
  const now = new Date();
  const staleBefore = new Date(Date.now() - STALE_LOCK_MS);

  return IndexingJob.findOneAndUpdate(
    {
      $or: [
        { status: 'PENDING', runAfter: { $lte: now } },
        { status: 'PROCESSING', lockedAt: { $lt: staleBefore } },
      ],
    },
    {
      $set: {
        status: 'PROCESSING',
        lockedAt: now,
        startedAt: now,
      },
      $inc: { attempts: 1 },
    },
    {
      sort: { priority: -1, createdAt: 1 },
      new: true,
    }
  );
}

async function executeJob(job) {
  const automation = await import('./seoAutomationService.js');
  const payload = job.payload || {};

  switch (job.jobType) {
    case 'SYNC_ALL': {
      const res = await automation.syncAllWebsiteUrls({
        initiatedBy: job.initiatedBy,
        adminId: job.adminId,
      });
      return `Synced ${res.syncedCount} URLs (${res.deletedMarkedCount} marked deleted).`;
    }
    case 'SYNC_URL': {
      await automation.syncSingleWebsiteUrl(payload.urlId || payload.path, {
        initiatedBy: job.initiatedBy,
        adminId: job.adminId,
      });
      return `Synchronized ${payload.path || payload.urlId}.`;
    }
    case 'REGENERATE_SITEMAP': {
      await generateSitemapXml();
      const settings = await getOrCreateSeoSettings();
      settings.lastSitemapGeneratedAt = new Date();
      await settings.save();
      return 'Regenerated dynamic sitemap.xml.';
    }
    case 'SYNC_LLMS': {
      await generateLlmsTxt();
      const settings = await getOrCreateSeoSettings();
      settings.lastLlmsSyncAt = new Date();
      await settings.save();
      return 'Synchronized llms.txt.';
    }
    case 'SUBMIT_SITEMAP': {
      const res = await automation.submitSitemapToProviders({
        provider: payload.provider || 'ALL',
        initiatedBy: job.initiatedBy,
        adminId: job.adminId,
      });
      const summary = res.results
        .map((r) => `${r.provider}: ${r.externalStatus}`)
        .join(', ');
      return `Sitemap submission executed (${summary}).`;
    }
    case 'SUBMIT_URL_BING': {
      const res = await automation.submitSingleUrlForIndexing({
        urlId: payload.urlId,
        path: payload.path,
        provider: 'BING_WEBMASTER',
        action: payload.action || 'SUBMIT',
        initiatedBy: job.initiatedBy,
        adminId: job.adminId,
      });
      return `Bing ${res.result.operation}: ${res.result.externalStatus}.`;
    }
    case 'INSPECT_URL_GSC': {
      const res = await automation.submitSingleUrlForIndexing({
        urlId: payload.urlId,
        path: payload.path,
        provider: 'GOOGLE_SEARCH_CONSOLE',
        action: 'INSPECT',
        initiatedBy: job.initiatedBy,
        adminId: job.adminId,
      });
      return `GSC Inspect: ${res.result.externalStatus}.`;
    }
    case 'SUBMIT_INDEXNOW': {
      // Get URLs to submit - either specific path or all published URLs
      let urlsToSubmit = [];

      if (payload.affectedPath) {
        // Submit specific path
        const baseUrl = resolveSiteBaseUrl(await getOrCreateSeoSettings());
        const fullUrl = `${baseUrl}${payload.affectedPath}`;
        urlsToSubmit = [fullUrl];
      } else {
        // Submit all published URLs from WebsiteUrl registry
        const records = await WebsiteUrl.find({
          contentStatus: 'PUBLISHED',
          noIndex: { $ne: true },
          includeInSitemap: { $ne: false },
        }).select('url').lean();

        urlsToSubmit = records.map(r => r.url).filter(Boolean);
      }

      if (urlsToSubmit.length === 0) {
        return 'No URLs to submit to IndexNow.';
      }

      // IndexNow recommends batches of up to 10,000 URLs, but we'll do smaller batches
      const batchSize = 1000;
      let totalSubmitted = 0;

      for (let i = 0; i < urlsToSubmit.length; i += batchSize) {
        const batch = urlsToSubmit.slice(i, i + batchSize);
        const result = await submitUrlsToIndexNow({ urls: batch });
        if (result.ok) {
          totalSubmitted += result.submittedCount || batch.length;
        }
      }

      return `IndexNow submission completed: ${totalSubmitted} URL(s) submitted.`;
    }
    case 'RUN_AUDIT': {
      const audit = await automation.runPersistentWebsiteAudit({
        scope: payload.scope || 'FULL',
        targetPaths: payload.targetPaths || [],
        initiatedBy: job.initiatedBy,
        adminId: job.adminId,
      });
      return `Audit checked ${audit.summary.urlsChecked} URLs (${audit.summary.criticalCount} critical).`;
    }
    case 'REFRESH_AEO_GEO': {
      const res = await automation.syncAllWebsiteUrls({
        initiatedBy: job.initiatedBy,
        adminId: job.adminId,
      });
      return `Refreshed AEO/GEO analysis for ${res.syncedCount} URLs.`;
    }
    default:
      throw new Error(`Unknown SEO job type: ${job.jobType}`);
  }
}

export async function processPendingJobs({ limit = 5 } = {}) {
  if (isDraining) return { processed: 0, completed: 0, failed: 0 };
  isDraining = true;

  let processed = 0;
  let completed = 0;
  let failed = 0;

  try {
    for (let i = 0; i < limit; i += 1) {
      const job = await claimNextPendingJob();
      if (!job) break;
      processed += 1;

      try {
        const resultSummary = await executeJob(job);
        job.status = 'COMPLETED';
        job.completedAt = new Date();
        job.lockedAt = null;
        job.resultSummary = String(resultSummary || '').slice(0, 1000);
        job.lastError = '';
        await job.save();
        completed += 1;
      } catch (err) {
        const message = String(err?.message || 'Job execution failed.').slice(0, 1500);
        job.lastError = message;
        job.lockedAt = null;

        if (job.attempts < job.maxAttempts) {
          const delayMs = calculateNextRetryDelayMs(job.attempts);
          job.status = 'PENDING';
          job.runAfter = new Date(Date.now() + delayMs);
        } else {
          job.status = 'FAILED';
          job.completedAt = new Date();
          failed += 1;
        }
        await job.save();
      }
    }
  } finally {
    isDraining = false;
  }

  return { processed, completed, failed };
}

export async function retryJobById(jobId) {
  const job = await IndexingJob.findById(jobId);
  if (!job) return null;
  job.status = 'PENDING';
  job.runAfter = new Date();
  job.lockedAt = null;
  job.attempts = 0;
  job.lastError = '';
  await job.save();
  return job.toJSON();
}

export async function retryFailedJobs() {
  const res = await IndexingJob.updateMany(
    { status: 'FAILED' },
    {
      $set: {
        status: 'PENDING',
        runAfter: new Date(),
        lockedAt: null,
        attempts: 0,
        lastError: '',
      },
    }
  );
  return { retriedCount: res.modifiedCount || 0 };
}

export function startSeoJobWorker() {
  if (workerTimer || !env.seoJobWorkerEnabled) return;
  const intervalMs = Math.max(5000, Number(env.seoJobPollIntervalMs) || 15000);
  workerTimer = setInterval(() => {
    processPendingJobs({ limit: 5 }).catch((err) => {
      console.warn('[SEO_WORKER] Poll cycle error:', err.message);
    });
  }, intervalMs);
  if (typeof workerTimer.unref === 'function') {
    workerTimer.unref();
  }
  console.log(`[SEO_WORKER] Started MongoDB job worker (interval: ${intervalMs}ms)`);
}

export function stopSeoJobWorker() {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
    console.log('[SEO_WORKER] Stopped MongoDB job worker.');
  }
}
