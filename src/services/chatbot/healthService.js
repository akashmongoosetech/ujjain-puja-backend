import { env } from '../../config/env.js';
import { ChatSession } from '../../models/ChatSession.js';
import { ChatMessage } from '../../models/ChatMessage.js';
import { ChatbotSettings } from '../../models/ChatbotSettings.js';
import { getActiveAiInfo, isAiConfigured } from '../ai/aiProvider.js';
import { getActiveProviderName } from '../ai/aiProvider.js';
import { searchSimilarKnowledge } from '../vectorSearch/vectorSearchService.js';
import { embedQueryText } from '../embeddings/embeddingService.js';
import { getLogStats } from './chatLogger.js';

const HEALTH_CHECK_TIMEOUT = 5000;

async function withTimeout(promise, ms, label) {
  let timeoutId;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(`${label} timeout after ${ms}ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    clearTimeout(timeoutId);
  }
}

async function checkDatabase() {
  const start = Date.now();
  try {
    await ChatSession.findOne().select('_id').lean().maxTimeMS(3000);
    return {
      status: 'healthy',
      latencyMs: Date.now() - start,
      details: 'MongoDB connection OK',
    };
  } catch (err) {
    return {
      status: 'unhealthy',
      latencyMs: Date.now() - start,
      details: err.message,
    };
  }
}

async function checkAiProvider() {
  const start = Date.now();
  const provider = getActiveProviderName();
  const aiInfo = getActiveAiInfo();

  if (!aiInfo.configured) {
    return {
      status: 'unhealthy',
      latencyMs: Date.now() - start,
      details: `${provider} API key not configured`,
      provider,
      model: aiInfo.chatModel,
    };
  }

  try {
    const testEmbedding = await withTimeout(
      embedQueryText('health check test query'),
      HEALTH_CHECK_TIMEOUT,
      'embedding'
    );

    const hasEmbedding = Array.isArray(testEmbedding) && testEmbedding.length > 0 && testEmbedding[0].length > 0;

    return {
      status: hasEmbedding ? 'healthy' : 'degraded',
      latencyMs: Date.now() - start,
      details: hasEmbedding ? 'Embedding generation OK' : 'Empty embedding returned',
      provider,
      model: aiInfo.chatModel,
      embeddingModel: aiInfo.embeddingModel,
    };
  } catch (err) {
    return {
      status: 'unhealthy',
      latencyMs: Date.now() - start,
      details: err.message,
      provider,
      model: aiInfo.chatModel,
    };
  }
}

async function checkVectorSearch() {
  const start = Date.now();
  try {
    const { vector } = await embedQueryText('test');
    const { results, searchEngine } = await withTimeout(
      searchSimilarKnowledge({ queryVector: vector, limit: 1 }),
      HEALTH_CHECK_TIMEOUT,
      'vector_search'
    );

    return {
      status: 'healthy',
      latencyMs: Date.now() - start,
      details: `Vector search (${searchEngine}) OK`,
      searchEngine,
      indexReady: results.length >= 0,
    };
  } catch (err) {
    return {
      status: 'unhealthy',
      latencyMs: Date.now() - start,
      details: err.message,
    };
  }
}

async function checkChatbotSettings() {
  const start = Date.now();
  try {
    const settings = await ChatbotSettings.findOne({ key: 'default' }).lean();
    if (!settings) {
      return {
        status: 'degraded',
        latencyMs: Date.now() - start,
        details: 'Default chatbot settings not found (will use defaults)',
      };
    }

    return {
      status: settings.enabled ? 'healthy' : 'degraded',
      latencyMs: Date.now() - start,
      details: settings.enabled ? 'Chatbot enabled' : 'Chatbot disabled by admin',
      assistantName: settings.assistantName,
      minRelevanceScore: settings.minRelevanceScore,
      maxContextDocs: settings.maxContextDocs,
      maxHistoryMessages: settings.maxHistoryMessages,
      lastSyncStatus: settings.syncMeta?.lastSyncStatus,
      lastFullSyncAt: settings.syncMeta?.lastFullSyncAt,
    };
  } catch (err) {
    return {
      status: 'unhealthy',
      latencyMs: Date.now() - start,
      details: err.message,
    };
  }
}

async function checkSessionStats() {
  const start = Date.now();
  try {
    const [totalSessions, activeSessions24h, totalMessages] = await Promise.all([
      ChatSession.countDocuments(),
      ChatSession.countDocuments({
        lastActivityAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      }),
      ChatMessage.countDocuments(),
    ]);

    return {
      status: 'healthy',
      latencyMs: Date.now() - start,
      details: 'Session stats retrieved',
      totalSessions,
      activeSessions24h,
      totalMessages,
    };
  } catch (err) {
    return {
      status: 'unhealthy',
      latencyMs: Date.now() - start,
      details: err.message,
    };
  }
}

async function checkLogs() {
  const start = Date.now();
  try {
    const stats = getLogStats();
    return {
      status: 'healthy',
      latencyMs: Date.now() - start,
      details: 'Log system OK',
      logFiles: stats.totalFiles,
      logFilesList: stats.files.slice(0, 3),
    };
  } catch (err) {
    return {
      status: 'degraded',
      latencyMs: Date.now() - start,
      details: err.message,
    };
  }
}

export async function getChatbotHealth() {
  const start = Date.now();

  const [
    database,
    aiProvider,
    vectorSearch,
    chatbotSettings,
    sessionStats,
    logs,
  ] = await Promise.allSettled([
    checkDatabase(),
    checkAiProvider(),
    checkVectorSearch(),
    checkChatbotSettings(),
    checkSessionStats(),
    checkLogs(),
  ]);

  const checks = {
    database: database.status === 'fulfilled' ? database.value : { status: 'unhealthy', details: database.reason?.message },
    aiProvider: aiProvider.status === 'fulfilled' ? aiProvider.value : { status: 'unhealthy', details: aiProvider.reason?.message },
    vectorSearch: vectorSearch.status === 'fulfilled' ? vectorSearch.value : { status: 'unhealthy', details: vectorSearch.reason?.message },
    chatbotSettings: chatbotSettings.status === 'fulfilled' ? chatbotSettings.value : { status: 'unhealthy', details: chatbotSettings.reason?.message },
    sessionStats: sessionStats.status === 'fulfilled' ? sessionStats.value : { status: 'unhealthy', details: sessionStats.reason?.message },
    logs: logs.status === 'fulfilled' ? logs.value : { status: 'unhealthy', details: logs.reason?.message },
  };

  const statuses = Object.values(checks).map(c => c.status);
  const hasUnhealthy = statuses.includes('unhealthy');
  const hasDegraded = statuses.includes('degraded');

  let overallStatus = 'healthy';
  if (hasUnhealthy) overallStatus = 'unhealthy';
  else if (hasDegraded) overallStatus = 'degraded';

  return {
    status: overallStatus,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    version: env.appVersion || '1.0.0',
    environment: env.nodeEnv || 'development',
    checks,
    totalLatencyMs: Date.now() - start,
  };
}

export async function getChatbotReadiness() {
  const health = await getChatbotHealth();

  const ready = health.status !== 'unhealthy' &&
    health.checks.database.status === 'healthy' &&
    health.checks.aiProvider.status === 'healthy' &&
    health.checks.chatbotSettings.status !== 'unhealthy';

  return {
    ready,
    status: ready ? 'ready' : 'not_ready',
    timestamp: new Date().toISOString(),
    blockingIssues: Object.entries(health.checks)
      .filter(([_, check]) => check.status === 'unhealthy')
      .map(([name, check]) => `${name}: ${check.details}`),
  };
}

export async function getChatbotLiveness() {
  const db = await checkDatabase();
  const alive = db.status === 'healthy';

  return {
    alive,
    status: alive ? 'alive' : 'dead',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  };
}