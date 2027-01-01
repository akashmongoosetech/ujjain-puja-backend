import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import * as fs from 'fs';
import path from 'path';

vi.mock('fs', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    existsSync: vi.fn(),
    mkdirSync: vi.fn(),
    createWriteStream: vi.fn(),
    statSync: vi.fn(),
    readdirSync: vi.fn(),
    renameSync: vi.fn(),
    unlinkSync: vi.fn(),
    readFileSync: vi.fn(),
    writeFileSync: vi.fn(),
  };
});

vi.mock('../../src/config/env.js', () => ({
  env: {
    logLevel: 'info',
    appVersion: '1.0.0',
    nodeEnv: 'test',
  }
}));

import {
  chatLogger,
  getRecentLogs,
  getLogStats,
  LOG_LEVELS,
  formatLogEntry
} from '../../src/services/chatbot/chatLogger.js';

describe('Chat Logger', () => {
  const mockFs = vi.mocked(fs);
  let consoleSpy;

  beforeEach(() => {
    vi.clearAllMocks();
    mockFs.existsSync.mockReturnValue(false);
    mockFs.mkdirSync.mockImplementation(() => {});
    mockFs.createWriteStream.mockReturnValue({
      write: vi.fn(),
      end: vi.fn(),
    });
    mockFs.statSync.mockReturnValue({ size: 1024, mtime: new Date() });
    mockFs.readdirSync.mockReturnValue([]);
    mockFs.readFileSync.mockReturnValue('');

    consoleSpy = {
      log: vi.spyOn(console, 'log').mockImplementation(() => {}),
      warn: vi.spyOn(console, 'warn').mockImplementation(() => {}),
      error: vi.spyOn(console, 'error').mockImplementation(() => {}),
    };
  });

  afterEach(() => {
    consoleSpy.log.mockRestore();
    consoleSpy.warn.mockRestore();
    consoleSpy.error.mockRestore();
  });

  describe('LOG_LEVELS', () => {
    it('should have correct level hierarchy', () => {
      expect(LOG_LEVELS.DEBUG).toBe(0);
      expect(LOG_LEVELS.INFO).toBe(1);
      expect(LOG_LEVELS.WARN).toBe(2);
      expect(LOG_LEVELS.ERROR).toBe(3);
      expect(LOG_LEVELS.CRITICAL).toBe(4);
    });
  });

  describe('formatLogEntry', () => {
    it('should format log entry with all required fields', () => {
      const entry = formatLogEntry(LOG_LEVELS.INFO, 'Test message', { key: 'value' });
      const parsed = JSON.parse(entry);

      expect(parsed.timestamp).toBeDefined();
      expect(parsed.level).toBe('INFO');
      expect(parsed.pid).toBe(process.pid);
      expect(parsed.message).toBe('Test message');
      expect(parsed.key).toBe('value');
      expect(parsed.service).toBe('chatbot');
      expect(parsed.version).toBe('1.0.0');
    });
  });

  describe('chatLogger methods', () => {
    it('should have all log methods', () => {
      expect(typeof chatLogger.debug).toBe('function');
      expect(typeof chatLogger.info).toBe('function');
      expect(typeof chatLogger.warn).toBe('function');
      expect(typeof chatLogger.error).toBe('function');
      expect(typeof chatLogger.critical).toBe('function');
    });

    it('should log chat events', () => {
      chatLogger.logChatEvent('message_sent', 'session-123', { userId: 'user-1' });
      expect(consoleSpy.log).toHaveBeenCalled();
    });

    it('should log RAG queries', () => {
      chatLogger.logRagQuery('session-123', 'test query', 5, 'atlas_vector_search', 0.85, 150);
      expect(consoleSpy.log).toHaveBeenCalled();
    });

    it('should log function calls', () => {
      chatLogger.logFunctionCall('session-123', 'getUserBookings', { userId: 'user-1' }, true, 200);
      expect(consoleSpy.log).toHaveBeenCalled();
    });

    it('should log AI requests', () => {
      chatLogger.logAiRequest('session-123', 'gemini', 'gemini-pro', 100, 200, 500, true);
      expect(consoleSpy.log).toHaveBeenCalled();
    });

    it('should log errors', () => {
      const error = new Error('Test error');
      error.code = 'TEST_ERROR';
      chatLogger.logError('session-123', 'test_operation', error, { context: 'test' });
      expect(consoleSpy.error).toHaveBeenCalled();
    });

    it('should log session events', () => {
      chatLogger.logSessionEvent('session-123', 'created', { userId: 'user-1' });
      expect(consoleSpy.log).toHaveBeenCalled();
    });

    it('should log sync events', () => {
      chatLogger.logSyncEvent('started', { forceReindex: true });
      expect(consoleSpy.log).toHaveBeenCalled();
    });
  });

  describe('getRecentLogs', () => {
    it('should return empty array when log file does not exist', () => {
      mockFs.existsSync.mockReturnValue(false);
      const logs = getRecentLogs(100);
      expect(logs).toEqual([]);
    });

    it('should parse log entries', () => {
      mockFs.existsSync.mockReturnValue(true);
      mockFs.readFileSync.mockReturnValue(
        JSON.stringify({ timestamp: '2024-01-01T00:00:00.000Z', level: 'INFO', message: 'Test' }) + '\n' +
        JSON.stringify({ timestamp: '2024-01-01T00:00:01.000Z', level: 'ERROR', message: 'Error' })
      );

      const logs = getRecentLogs(100);
      expect(logs).toHaveLength(2);
      expect(logs[0].level).toBe('INFO');
      expect(logs[1].level).toBe('ERROR');
    });

    it('should handle malformed lines', () => {
      mockFs.existsSync.mockReturnValue(true);
      mockFs.readFileSync.mockReturnValue(
        JSON.stringify({ level: 'INFO' }) + '\n' +
        'invalid json line\n' +
        JSON.stringify({ level: 'ERROR' })
      );

      const logs = getRecentLogs(100);
      expect(logs).toHaveLength(3);
      expect(logs[1]).toHaveProperty('raw');
    });
  });

  describe('getLogStats', () => {
    it('should return empty when directory does not exist', () => {
      mockFs.existsSync.mockReturnValue(false);
      const stats = getLogStats();
      expect(stats.files).toEqual([]);
      expect(stats.totalFiles).toBe(0);
    });

    it('should return file stats', () => {
      mockFs.existsSync.mockReturnValue(true);
      mockFs.readdirSync.mockReturnValue(['chatbot-2024-01-01.log', 'chatbot-2024-01-02.log']);
      mockFs.statSync
        .mockReturnValueOnce({ size: 1024, mtime: new Date('2024-01-02') })
        .mockReturnValueOnce({ size: 2048, mtime: new Date('2024-01-01') });

      const stats = getLogStats();
      expect(stats.totalFiles).toBe(2);
      expect(stats.files).toHaveLength(2);
      expect(stats.files[0].file).toBe('chatbot-2024-01-02.log'); // Sorted by date desc
    });
  });
});