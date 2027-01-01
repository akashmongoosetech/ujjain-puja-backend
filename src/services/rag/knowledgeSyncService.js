import { Puja } from '../../models/Puja.js';
import { Category } from '../../models/Category.js';
import { Pandit } from '../../models/Pandit.js';
import { Setting } from '../../models/Setting.js';
import { ChatbotSettings } from '../../models/ChatbotSettings.js';
import { ChatKnowledge } from '../../models/ChatKnowledge.js';
import { isAiConfigured, getActiveAiInfo } from '../ai/aiProvider.js';
import { computeContentHash, embedDocumentBatch, embedDocumentText } from '../embeddings/embeddingService.js';
import { getDetectedSearchEngine } from '../vectorSearch/vectorSearchService.js';
import {
  formatCategoryKnowledge,
  formatFaqKnowledge,
  formatPanditKnowledge,
  formatPujaKnowledge,
  formatSettingKnowledge,
} from './knowledgeFormatter.js';

// Socket.IO instance for real-time knowledge sync notifications
let knowledgeSyncIo = null;

export function setKnowledgeSyncSocketIO(socketIOInstance) {
  knowledgeSyncIo = socketIOInstance;
}

const syncQueue = [];
let queueRunning = false;

async function processQueue() {
  if (queueRunning) return;
  queueRunning = true;
  while (syncQueue.length > 0) {
    const job = syncQueue.shift();
    try {
      await job.fn();
    } catch (err) {
      if (job.attempts < 2) {
        job.attempts += 1;
        console.warn(`[RAG-SYNC] Retrying job "${job.label}" (attempt ${job.attempts + 1}): ${err.message}`);
        syncQueue.push(job);
      } else {
        console.error(`[RAG-SYNC] Job "${job.label}" failed permanently: ${err.message}`);
      }
    }
  }
  queueRunning = false;
}

/**
 * Enqueues a non-blocking background synchronization job (System B)
 * so admin CRUD responses stay fast while vector records stay live.
 */
export function scheduleBackgroundSync(label, fn) {
  syncQueue.push({ label, fn, attempts: 0 });
  setImmediate(() => {
    processQueue().catch((err) => console.error('[RAG-SYNC] Queue error:', err.message));
  });
}

export async function upsertKnowledgeDocument(formatted) {
  if (!formatted) return { action: 'skipped' };

  const contentHash = computeContentHash(formatted.content);
  const { embeddingModel } = getActiveAiInfo();

  const existing = await ChatKnowledge.findOne({
    sourceType: formatted.sourceType,
    sourceId: formatted.sourceId,
  }).select('contentHash embeddingModel syncStatus');

  // Skip re-embedding unchanged records to save latency and API cost
  if (
    existing &&
    existing.contentHash === contentHash &&
    existing.embeddingModel === embeddingModel &&
    existing.syncStatus === 'INDEXED'
  ) {
    await ChatKnowledge.updateOne(
      { _id: existing._id },
      { $set: { sourceUpdatedAt: formatted.sourceUpdatedAt, isActive: true } }
    );
    return { action: 'unchanged' };
  }

  if (!isAiConfigured()) {
    await ChatKnowledge.findOneAndUpdate(
      { sourceType: formatted.sourceType, sourceId: formatted.sourceId },
      {
        $set: {
          ...formatted,
          contentHash,
          isActive: true,
          syncStatus: 'PENDING',
          syncError: 'AI provider API key not configured; embedding pending.',
        },
      },
      { upsert: true }
    );
    return { action: 'pending_no_key' };
  }

  try {
    const { vector, model, dimensions } = await embedDocumentText(formatted.content);
    await ChatKnowledge.findOneAndUpdate(
      { sourceType: formatted.sourceType, sourceId: formatted.sourceId },
      {
        $set: {
          ...formatted,
          contentHash,
          embedding: vector,
          embeddingModel: model,
          embeddingDimensions: dimensions,
          isActive: true,
          syncStatus: 'INDEXED',
          syncError: '',
          lastIndexedAt: new Date(),
        },
      },
      { upsert: true }
    );
    return { action: 'indexed' };
  } catch (err) {
    await ChatKnowledge.findOneAndUpdate(
      { sourceType: formatted.sourceType, sourceId: formatted.sourceId },
      {
        $set: {
          ...formatted,
          contentHash,
          isActive: true,
          syncStatus: 'FAILED',
          syncError: String(err.message || 'Embedding failed').slice(0, 400),
        },
      },
      { upsert: true }
    );
    throw err;
  }
}

export async function deleteKnowledgeDocument(sourceType, sourceId) {
  const result = await ChatKnowledge.deleteOne({
    sourceType,
    sourceId: String(sourceId),
  });
  console.log(`[RAG-SYNC] Removed ${sourceType}:${sourceId} (deleted=${result.deletedCount})`);
  return result.deletedCount;
}

export async function syncPujaById(pujaId) {
  const puja = await Puja.findById(pujaId);
  if (!puja || puja.isActive === false) {
    return deleteKnowledgeDocument('PUJA', pujaId);
  }
  const formatted = formatPujaKnowledge(puja);
  return upsertKnowledgeDocument(formatted);
}

export async function syncCategoryById(categoryId) {
  const category = await Category.findById(categoryId);
  if (!category || category.isActive === false) {
    return deleteKnowledgeDocument('CATEGORY', categoryId);
  }
  const formatted = formatCategoryKnowledge(category);
  return upsertKnowledgeDocument(formatted);
}

export async function syncPanditById(panditId) {
  const pandit = await Pandit.findById(panditId);
  if (!pandit || pandit.status !== 'ACTIVE') {
    return deleteKnowledgeDocument('PANDIT', panditId);
  }
  const formatted = formatPanditKnowledge(pandit);
  return upsertKnowledgeDocument(formatted);
}

export async function syncPublicSettingsKnowledge() {
  const [setting, chatbotSettings] = await Promise.all([
    Setting.findOne({ key: 'platform' }),
    ChatbotSettings.findOne({ key: 'default' }),
  ]);
  const infoDoc = formatSettingKnowledge(setting, chatbotSettings);
  await upsertKnowledgeDocument(infoDoc);

  // Sync dynamic public FAQs configured in ChatbotSettings
  const activeFaqIds = [];
  const faqs = chatbotSettings?.publicFaqs || [];
  for (let i = 0; i < faqs.length; i += 1) {
    const formatted = formatFaqKnowledge(faqs[i], i, chatbotSettings?.updatedAt);
    if (formatted) {
      activeFaqIds.push(formatted.sourceId);
      await upsertKnowledgeDocument(formatted);
    }
  }

  // Delete removed FAQ embeddings
  await ChatKnowledge.deleteMany({
    sourceType: 'FAQ',
    sourceId: { $nin: activeFaqIds },
  });
}

/**
 * Incremental full knowledge sync:
 * - Only embeds new or content-changed documents (SHA-256 hash diffing).
 * - Removes orphaned embeddings whose source records were deleted or deactivated.
 */
export async function runIncrementalFullSync({ forceReindex = false } = {}) {
  const startedAt = Date.now();
  await ChatbotSettings.findOneAndUpdate(
    { key: 'default' },
    { $set: { 'syncMeta.lastSyncStatus': 'RUNNING' } },
    { upsert: true }
  );

  // Emit progress: starting
  emitKnowledgeSyncProgress({ stage: 'starting', message: 'Initializing knowledge sync...' });

  const summary = {
    indexed: 0,
    unchanged: 0,
    removed: 0,
    failed: 0,
    pendingNoKey: 0,
    aiConfigured: isAiConfigured(),
  };

  try {
    const [pujas, categories, pandits, setting, chatbotSettings] = await Promise.all([
      Puja.find({ isActive: { $ne: false } }),
      Category.find({ isActive: { $ne: false } }),
      Pandit.find({ status: 'ACTIVE' }),
      Setting.findOne({ key: 'platform' }),
      ChatbotSettings.findOne({ key: 'default' }),
    ]);

    const docs = [
      ...pujas.map(formatPujaKnowledge),
      ...categories.map(formatCategoryKnowledge),
      ...pandits.map(formatPanditKnowledge),
      formatSettingKnowledge(setting, chatbotSettings),
      ...(chatbotSettings?.publicFaqs || []).map((f, i) =>
        formatFaqKnowledge(f, i, chatbotSettings?.updatedAt)
      ),
    ].filter(Boolean);

    // Emit progress: collected documents
    emitKnowledgeSyncProgress({
      stage: 'collecting',
      message: `Collected ${docs.length} documents for sync`,
      totalDocuments: docs.length,
    });

    const activeKeys = new Set(docs.map((d) => `${d.sourceType}::${d.sourceId}`));
    const { embeddingModel } = getActiveAiInfo();
    const existingRows = await ChatKnowledge.find({}).select('sourceType sourceId contentHash embeddingModel syncStatus');
    const existingMap = new Map(existingRows.map((r) => [`${r.sourceType}::${r.sourceId}`, r]));

    // 1. Delete orphaned vectors
    const orphanIds = existingRows
      .filter((r) => !activeKeys.has(`${r.sourceType}::${r.sourceId}`))
      .map((r) => r._id);
    if (orphanIds.length > 0) {
      const del = await ChatKnowledge.deleteMany({ _id: { $in: orphanIds } });
      summary.removed = del.deletedCount || 0;
    }

    // Emit progress: cleaning orphans
    emitKnowledgeSyncProgress({
      stage: 'cleaning',
      message: `Removed ${summary.removed} orphaned documents`,
      removed: summary.removed,
    });

    // 2. Partition docs needing embeddings vs unchanged
    const toEmbed = [];
    for (const doc of docs) {
      const key = `${doc.sourceType}::${doc.sourceId}`;
      const contentHash = computeContentHash(doc.content);
      const prev = existingMap.get(key);
      const unchanged =
        !forceReindex &&
        prev &&
        prev.contentHash === contentHash &&
        prev.embeddingModel === embeddingModel &&
        prev.syncStatus === 'INDEXED';

      if (unchanged) {
        await ChatKnowledge.updateOne(
          { _id: prev._id },
          { $set: { sourceUpdatedAt: doc.sourceUpdatedAt, isActive: true } }
        );
        summary.unchanged += 1;
      } else {
        toEmbed.push({ doc, contentHash });
      }
    }

    // Emit progress: embedding
    emitKnowledgeSyncProgress({
      stage: 'embedding',
      message: `Embedding ${toEmbed.length} new/changed documents`,
      toEmbed: toEmbed.length,
      unchanged: summary.unchanged,
    });

    // 3. Batch embed new/changed documents
    if (toEmbed.length > 0) {
      if (!isAiConfigured()) {
        for (const item of toEmbed) {
          await ChatKnowledge.findOneAndUpdate(
            { sourceType: item.doc.sourceType, sourceId: item.doc.sourceId },
            {
              $set: {
                ...item.doc,
                contentHash: item.contentHash,
                isActive: true,
                syncStatus: 'PENDING',
                syncError: 'AI provider API key not configured; embedding pending.',
              },
            },
            { upsert: true }
          );
          summary.pendingNoKey += 1;
        }
      } else {
        try {
          const embeddings = await embedDocumentBatch(toEmbed.map((i) => i.doc.content));
          for (let idx = 0; idx < toEmbed.length; idx += 1) {
            const { doc, contentHash } = toEmbed[idx];
            const emb = embeddings[idx];
            await ChatKnowledge.findOneAndUpdate(
              { sourceType: doc.sourceType, sourceId: doc.sourceId },
              {
                $set: {
                  ...doc,
                  contentHash,
                  embedding: emb.vector,
                  embeddingModel: emb.model,
                  embeddingDimensions: emb.dimensions,
                  isActive: true,
                  syncStatus: 'INDEXED',
                  syncError: '',
                  lastIndexedAt: new Date(),
                },
              },
              { upsert: true }
            );
            summary.indexed += 1;
          }
        } catch (err) {
          summary.failed += toEmbed.length;
          console.error('[RAG-SYNC] Batch embedding failed:', err.message);
          for (const { doc, contentHash } of toEmbed) {
            await ChatKnowledge.findOneAndUpdate(
              { sourceType: doc.sourceType, sourceId: doc.sourceId },
              {
                $set: {
                  ...doc,
                  contentHash,
                  isActive: true,
                  syncStatus: 'FAILED',
                  syncError: String(err.message || 'Batch embedding failed').slice(0, 400),
                },
              },
              { upsert: true }
            );
          }
        }
      }
    }

    const durationMs = Date.now() - startedAt;
    const status =
      summary.failed > 0 ? (summary.indexed > 0 ? 'PARTIAL' : 'FAILED') : 'COMPLETED';
    const summaryText = `Indexed ${summary.indexed}, unchanged ${summary.unchanged}, removed ${summary.removed}, failed ${summary.failed}${summary.pendingNoKey ? `, pending (no API key) ${summary.pendingNoKey}` : ''} in ${durationMs}ms.`;

    await ChatbotSettings.findOneAndUpdate(
      { key: 'default' },
      {
        $set: {
          'syncMeta.lastFullSyncAt': new Date(),
          'syncMeta.lastSyncStatus': status,
          'syncMeta.lastSyncSummary': summaryText,
        },
      },
      { upsert: true }
    );

    // Emit progress: complete
    emitKnowledgeSyncProgress({
      stage: 'complete',
      message: 'Knowledge sync completed',
      status,
      summary,
      durationMs,
    });

    // Emit final sync update to refresh admin dashboards
    await emitKnowledgeSyncUpdate({ status, summary, summaryText });

    return { status, summary, summaryText, durationMs };
  } catch (err) {
    await ChatbotSettings.findOneAndUpdate(
      { key: 'default' },
      {
        $set: {
          'syncMeta.lastFullSyncAt': new Date(),
          'syncMeta.lastSyncStatus': 'FAILED',
          'syncMeta.lastSyncSummary': err.message,
        },
      },
      { upsert: true }
    );

    // Emit error progress
    emitKnowledgeSyncProgress({
      stage: 'error',
      message: `Sync failed: ${err.message}`,
      error: err.message,
    });

    throw err;
  }
}

export async function getKnowledgeStatus() {
  const [counts, chatbotSettings] = await Promise.all([
    ChatKnowledge.aggregate([
      {
        $group: {
          _id: { sourceType: '$sourceType', syncStatus: '$syncStatus' },
          count: { $sum: 1 },
        },
      },
    ]),
    ChatbotSettings.findOne({ key: 'default' }).select('syncMeta'),
  ]);

  const byType = {};
  const byStatus = { INDEXED: 0, PENDING: 0, FAILED: 0 };
  let total = 0;

  for (const row of counts) {
    const type = row._id.sourceType;
    const status = row._id.syncStatus;
    byType[type] = (byType[type] || 0) + row.count;
    byStatus[status] = (byStatus[status] || 0) + row.count;
    total += row.count;
  }

  return {
    totalDocuments: total,
    byType,
    byStatus,
    queueDepth: syncQueue.length,
    searchEngine: getDetectedSearchEngine(),
    ai: getActiveAiInfo(),
    syncMeta: chatbotSettings?.syncMeta || {
      lastFullSyncAt: null,
      lastSyncStatus: 'IDLE',
      lastSyncSummary: '',
    },
  };
}

/**
 * Emit real-time knowledge sync update to connected admin clients
 * Called after sync operations complete to refresh admin dashboards
 */
export async function emitKnowledgeSyncUpdate(update = {}) {
  if (!knowledgeSyncIo) return;

  try {
    const status = await getKnowledgeStatus();
    const payload = {
      type: 'knowledge:sync_update',
      timestamp: new Date().toISOString(),
      status,
      ...update,
    };

    // Emit to all admin rooms
    knowledgeSyncIo.to('role:ADMIN').emit('knowledge:sync_update', payload);
  } catch (err) {
    console.error('[RAG-SYNC] Failed to emit knowledge sync update:', err.message);
  }
}

/**
 * Emit knowledge sync progress event during long-running sync operations
 */
export function emitKnowledgeSyncProgress(progress) {
  if (!knowledgeSyncIo) return;

  try {
    knowledgeSyncIo.to('role:ADMIN').emit('knowledge:sync_progress', {
      type: 'knowledge:sync_progress',
      timestamp: new Date().toISOString(),
      ...progress,
    });
  } catch (err) {
    console.error('[RAG-SYNC] Failed to emit knowledge sync progress:', err.message);
  }
}
