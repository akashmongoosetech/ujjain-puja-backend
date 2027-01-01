import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/models/ChatSession.js', () => ({
  ChatSession: {
    findOne: vi.fn(),
    countDocuments: vi.fn(),
  }
}));

vi.mock('../../src/models/ChatMessage.js', () => ({
  ChatMessage: {
    countDocuments: vi.fn(),
  }
}));

vi.mock('../../src/models/ChatbotSettings.js', () => ({
  ChatbotSettings: {
    findOne: vi.fn(),
  }
}));

vi.mock('../../src/services/ai/aiProvider.js', () => ({
  getActiveProviderName: vi.fn(),
  getActiveAiInfo: vi.fn(),
  isAiConfigured: vi.fn(),
}));

vi.mock('../../src/services/vectorSearch/vectorSearchService.js', () => ({
  searchSimilarKnowledge: vi.fn(),
}));

vi.mock('../../src/services/embeddings/embeddingService.js', () => ({
  embedQueryText: vi.fn(),
}));

vi.mock('../../src/services/chatbot/chatLogger.js', () => ({
  getLogStats: vi.fn(),
}));

import {
  checkDatabase,
  checkAiProvider,
  checkVectorSearch,
  checkChatbotSettings,
  checkSessionStats,
  checkLogs,
  getChatbotHealth,
  getChatbotReadiness,
  getChatbotLiveness,
} from '../../src/services/chatbot/healthService.js';

import { ChatSession } from '../../src/models/ChatSession.js';
import { ChatMessage } from '../../src/models/ChatMessage.js';
import { ChatbotSettings } from '../../src/models/ChatbotSettings.js';
import { getActiveProviderName, getActiveAiInfo } from '../../src/services/ai/aiProvider.js';
import { searchSimilarKnowledge } from '../../src/services/vectorSearch/vectorSearchService.js';
import { embedQueryText } from '../../src/services/embeddings/embeddingService.js';
import { getLogStats } from '../../src/services/chatbot/chatLogger.js';

describe('Health Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('checkDatabase', () => {
    it('should return healthy when DB responds', async () => {
      ChatSession.findOne.mockReturnValue({
        select: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        maxTimeMS: vi.fn().mockResolvedValue({ _id: 'test' }),
      });

      const result = await checkDatabase();
      expect(result.status).toBe('healthy');
      expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    });

    it('should return unhealthy on error', async () => {
      ChatSession.findOne.mockReturnValue({
        select: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        maxTimeMS: vi.fn().mockRejectedValue(new Error('Connection failed')),
      });

      const result = await checkDatabase();
      expect(result.status).toBe('unhealthy');
      expect(result.details).toContain('Connection failed');
    });
  });

  describe('checkAiProvider', () => {
    it('should return unhealthy when not configured', async () => {
      getActiveProviderName.mockReturnValue('gemini');
      getActiveAiInfo.mockReturnValue({
        provider: 'gemini',
        configured: false,
        chatModel: 'gemini-pro',
        embeddingModel: 'embedding-001',
      });

      const result = await checkAiProvider();
      expect(result.status).toBe('unhealthy');
      expect(result.details).toContain('not configured');
    });

    it('should return healthy when embedding works', async () => {
      getActiveProviderName.mockReturnValue('gemini');
      getActiveAiInfo.mockReturnValue({
        provider: 'gemini',
        configured: true,
        chatModel: 'gemini-pro',
        embeddingModel: 'embedding-001',
      });
      embedQueryText.mockResolvedValue([[0.1, 0.2, 0.3]]);

      const result = await checkAiProvider();
      expect(result.status).toBe('healthy');
      expect(result.provider).toBe('gemini');
    });

    it('should return degraded when embedding returns empty', async () => {
      getActiveProviderName.mockReturnValue('gemini');
      getActiveAiInfo.mockReturnValue({
        provider: 'gemini',
        configured: true,
        chatModel: 'gemini-pro',
        embeddingModel: 'embedding-001',
      });
      embedQueryText.mockResolvedValue([[]]);

      const result = await checkAiProvider();
      expect(result.status).toBe('degraded');
    });

    it('should return unhealthy on embedding error', async () => {
      getActiveProviderName.mockReturnValue('gemini');
      getActiveAiInfo.mockReturnValue({
        provider: 'gemini',
        configured: true,
        chatModel: 'gemini-pro',
        embeddingModel: 'embedding-001',
      });
      embedQueryText.mockRejectedValue(new Error('API error'));

      const result = await checkAiProvider();
      expect(result.status).toBe('unhealthy');
    });
  });

  describe('checkVectorSearch', () => {
    it('should return healthy when vector search works', async () => {
      embedQueryText.mockResolvedValue([[0.1, 0.2, 0.3]]);
      searchSimilarKnowledge.mockResolvedValue({
        results: [{ sourceType: 'PUJA', score: 0.9 }],
        searchEngine: 'atlas_vector_search',
      });

      const result = await checkVectorSearch();
      expect(result.status).toBe('healthy');
      expect(result.searchEngine).toBe('atlas_vector_search');
    });

    it('should return unhealthy on error', async () => {
      embedQueryText.mockRejectedValue(new Error('Vector search failed'));

      const result = await checkVectorSearch();
      expect(result.status).toBe('unhealthy');
    });
  });

  describe('checkChatbotSettings', () => {
    it('should return degraded when settings not found', async () => {
      ChatbotSettings.findOne.mockResolvedValue(null);

      const result = await checkChatbotSettings();
      expect(result.status).toBe('degraded');
      expect(result.details).toContain('not found');
    });

    it('should return healthy when enabled', async () => {
      ChatbotSettings.findOne.mockResolvedValue({
        enabled: true,
        assistantName: 'Test Assistant',
        minRelevanceScore: 0.5,
        maxContextDocs: 5,
        maxHistoryMessages: 10,
        syncMeta: {
          lastSyncStatus: 'COMPLETED',
          lastFullSyncAt: new Date(),
        },
      });

      const result = await checkChatbotSettings();
      expect(result.status).toBe('healthy');
      expect(result.assistantName).toBe('Test Assistant');
    });

    it('should return degraded when disabled', async () => {
      ChatbotSettings.findOne.mockResolvedValue({
        enabled: false,
      });

      const result = await checkChatbotSettings();
      expect(result.status).toBe('degraded');
    });
  });

  describe('checkSessionStats', () => {
    it('should return stats', async () => {
      ChatSession.countDocuments
        .mockResolvedValueOnce(100) // total
        .mockResolvedValueOnce(25); // active 24h
      ChatMessage.countDocuments.mockResolvedValue(500);

      const result = await checkSessionStats();
      expect(result.status).toBe('healthy');
      expect(result.totalSessions).toBe(100);
      expect(result.activeSessions24h).toBe(25);
      expect(result.totalMessages).toBe(500);
    });
  });

  describe('checkLogs', () => {
    it('should return healthy with log stats', async () => {
      getLogStats.mockReturnValue({
        files: [{ file: 'chatbot-2024-01-01.log', size: 1024, modified: new Date() }],
        totalFiles: 1,
      });

      const result = await checkLogs();
      expect(result.status).toBe('healthy');
      expect(result.logFiles).toBe(1);
    });
  });

  describe('getChatbotHealth', () => {
    it('should aggregate all checks', async () => {
      ChatSession.findOne.mockReturnValue({
        select: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        maxTimeMS: vi.fn().mockResolvedValue({ _id: 'test' }),
      });
      ChatSession.countDocuments
        .mockResolvedValueOnce(100)
        .mockResolvedValueOnce(25);
      ChatMessage.countDocuments.mockResolvedValue(500);
      getActiveProviderName.mockReturnValue('gemini');
      getActiveAiInfo.mockReturnValue({
        provider: 'gemini',
        configured: true,
        chatModel: 'gemini-pro',
        embeddingModel: 'embedding-001',
      });
      embedQueryText.mockResolvedValue([[0.1, 0.2, 0.3]]);
      searchSimilarKnowledge.mockResolvedValue({
        results: [],
        searchEngine: 'atlas_vector_search',
      });
      ChatbotSettings.findOne.mockResolvedValue({
        enabled: true,
        assistantName: 'Test',
        minRelevanceScore: 0.5,
        maxContextDocs: 5,
        maxHistoryMessages: 10,
        syncMeta: { lastSyncStatus: 'COMPLETED', lastFullSyncAt: new Date() },
      });
      getLogStats.mockReturnValue({ files: [], totalFiles: 0 });

      const health = await getChatbotHealth();
      expect(health.status).toBe('healthy');
      expect(health.checks).toHaveProperty('database');
      expect(health.checks).toHaveProperty('aiProvider');
      expect(health.checks).toHaveProperty('vectorSearch');
      expect(health.checks).toHaveProperty('chatbotSettings');
      expect(health.checks).toHaveProperty('sessionStats');
      expect(health.checks).toHaveProperty('logs');
    });
  });

  describe('getChatbotReadiness', () => {
    it('should return ready when all critical checks pass', async () => {
      ChatSession.findOne.mockReturnValue({
        select: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        maxTimeMS: vi.fn().mockResolvedValue({ _id: 'test' }),
      });
      getActiveProviderName.mockReturnValue('gemini');
      getActiveAiInfo.mockReturnValue({
        provider: 'gemini',
        configured: true,
        chatModel: 'gemini-pro',
        embeddingModel: 'embedding-001',
      });
      embedQueryText.mockResolvedValue([[0.1, 0.2, 0.3]]);
      ChatbotSettings.findOne.mockResolvedValue({
        enabled: true,
      });

      const readiness = await getChatbotReadiness();
      expect(readiness.ready).toBe(true);
      expect(readiness.status).toBe('ready');
    });

    it('should return not_ready when database fails', async () => {
      ChatSession.findOne.mockReturnValue({
        select: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        maxTimeMS: vi.fn().mockRejectedValue(new Error('DB down')),
      });
      getActiveProviderName.mockReturnValue('gemini');
      getActiveAiInfo.mockReturnValue({
        provider: 'gemini',
        configured: true,
        chatModel: 'gemini-pro',
        embeddingModel: 'embedding-001',
      });
      embedQueryText.mockResolvedValue([[0.1, 0.2, 0.3]]);
      ChatbotSettings.findOne.mockResolvedValue({
        enabled: true,
      });

      const readiness = await getChatbotReadiness();
      expect(readiness.ready).toBe(false);
      expect(readiness.status).toBe('not_ready');
      expect(readiness.blockingIssues.length).toBeGreaterThan(0);
    });
  });

  describe('getChatbotLiveness', () => {
    it('should return alive when database healthy', async () => {
      ChatSession.findOne.mockReturnValue({
        select: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        maxTimeMS: vi.fn().mockResolvedValue({ _id: 'test' }),
      });

      const liveness = await getChatbotLiveness();
      expect(liveness.alive).toBe(true);
      expect(liveness.status).toBe('alive');
    });

    it('should return dead when database unhealthy', async () => {
      ChatSession.findOne.mockReturnValue({
        select: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        maxTimeMS: vi.fn().mockRejectedValue(new Error('DB down')),
      });

      const liveness = await getChatbotLiveness();
      expect(liveness.alive).toBe(false);
      expect(liveness.status).toBe('dead');
    });
  });
});