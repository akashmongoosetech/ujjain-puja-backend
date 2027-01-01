import { env } from '../../config/env.js';
import fs from 'fs';
import path from 'path';

export const LOG_LEVELS = {
  DEBUG: 0,
  INFO: 1,
  WARN: 2,
  ERROR: 3,
  CRITICAL: 4,
};

const CURRENT_LOG_LEVEL = LOG_LEVELS[env.logLevel?.toUpperCase()] ?? LOG_LEVELS.INFO;

const LOG_DIR = path.join(process.cwd(), 'logs', 'chatbot');
const MAX_LOG_FILE_SIZE = 10 * 1024 * 1024;
const MAX_LOG_FILES = 7;

let writeStream = null;
let currentLogDate = null;

function ensureLogDirectory() {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }
}

function getLogFilePath() {
  const date = new Date().toISOString().split('T')[0];
  return path.join(LOG_DIR, `chatbot-${date}.log`);
}

function rotateLogIfNeeded() {
  const logFile = getLogFilePath();
  const today = new Date().toISOString().split('T')[0];

  if (currentLogDate !== today) {
    if (writeStream) {
      writeStream.end();
    }
    currentLogDate = today;
    writeStream = fs.createWriteStream(logFile, { flags: 'a' });
  }

  if (writeStream && fs.existsSync(logFile)) {
    const stats = fs.statSync(logFile);
    if (stats.size >= MAX_LOG_FILE_SIZE) {
      writeStream.end();
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const rotatedPath = logFile.replace('.log', `-${timestamp}.log`);
      fs.renameSync(logFile, rotatedPath);
      writeStream = fs.createWriteStream(logFile, { flags: 'a' });

      cleanupOldLogs();
    }
  }
}

function cleanupOldLogs() {
  try {
    const files = fs.readdirSync(LOG_DIR)
      .filter(f => f.startsWith('chatbot-') && f.endsWith('.log'))
      .map(f => ({
        name: f,
        path: path.join(LOG_DIR, f),
        mtime: fs.statSync(path.join(LOG_DIR, f)).mtime,
      }))
      .sort((a, b) => b.mtime - a.mtime);

    if (files.length > MAX_LOG_FILES) {
      for (let i = MAX_LOG_FILES; i < files.length; i++) {
        fs.unlinkSync(files[i].path);
      }
    }
  } catch (err) {
    console.error('[CHAT_LOGGER] Failed to cleanup old logs:', err.message);
  }
}

export function formatLogEntry(level, message, meta = {}) {
  const timestamp = new Date().toISOString();
  const pid = process.pid;
  const levelName = Object.keys(LOG_LEVELS).find(k => LOG_LEVELS[k] === level) || 'UNKNOWN';

  const entry = {
    timestamp,
    level: levelName,
    pid,
    message,
    ...meta,
    service: 'chatbot',
    version: env.appVersion || '1.0.0',
  };

  return JSON.stringify(entry);
}

function shouldLog(level) {
  return level >= CURRENT_LOG_LEVEL;
}

function writeLog(level, message, meta = {}) {
  if (!shouldLog(level)) return;

  ensureLogDirectory();
  rotateLogIfNeeded();

  const entry = formatLogEntry(level, message, meta);

  if (writeStream) {
    writeStream.write(entry + '\n');
  }

  if (level >= LOG_LEVELS.WARN) {
    const consoleMethod = level >= LOG_LEVELS.ERROR ? console.error : console.warn;
    consoleMethod(`[CHATBOT ${formatLogEntry(level, message, meta)}]`);
  } else if (level === LOG_LEVELS.INFO) {
    console.log(`[CHATBOT] ${message}`, meta);
  }
}

export const chatLogger = {
  debug: (message, meta) => writeLog(LOG_LEVELS.DEBUG, message, meta),
  info: (message, meta) => writeLog(LOG_LEVELS.INFO, message, meta),
  warn: (message, meta) => writeLog(LOG_LEVELS.WARN, message, meta),
  error: (message, meta) => writeLog(LOG_LEVELS.ERROR, message, meta),
  critical: (message, meta) => writeLog(LOG_LEVELS.CRITICAL, message, meta),

  logChatEvent: (eventType, sessionId, meta = {}) => {
    chatLogger.info(`chat_${eventType}`, {
      eventType,
      sessionId,
      ...meta,
    });
  },

  logRagQuery: (sessionId, query, resultsCount, searchEngine, confidence, latencyMs) => {
    chatLogger.info('rag_query', {
      sessionId,
      query: query?.slice(0, 200),
      resultsCount,
      searchEngine,
      confidence,
      latencyMs,
    });
  },

  logFunctionCall: (sessionId, functionName, args, success, latencyMs, error = null) => {
    chatLogger.info('function_call', {
      sessionId,
      functionName,
      args: JSON.stringify(args).slice(0, 500),
      success,
      latencyMs,
      error: error?.message,
    });
  },

  logAiRequest: (sessionId, provider, model, tokensIn, tokensOut, latencyMs, success, error = null) => {
    const level = success ? LOG_LEVELS.INFO : LOG_LEVELS.ERROR;
    writeLog(level, 'ai_request', {
      sessionId,
      provider,
      model,
      tokensIn,
      tokensOut,
      latencyMs,
      success,
      error: error?.message,
    });
  },

  logError: (sessionId, operation, error, context = {}) => {
    chatLogger.error(`chat_error_${operation}`, {
      sessionId,
      operation,
      error: {
        name: error?.name,
        message: error?.message,
        stack: error?.stack?.slice(0, 1000),
        code: error?.code,
        statusCode: error?.statusCode,
      },
      ...context,
    });
  },

  logSessionEvent: (sessionId, eventType, meta = {}) => {
    chatLogger.info(`session_${eventType}`, {
      sessionId,
      eventType,
      ...meta,
    });
  },

  logSyncEvent: (eventType, details = {}) => {
    chatLogger.info(`sync_${eventType}`, {
      eventType,
      ...details,
    });
  },
};

export function getRecentLogs(lines = 100) {
  try {
    const logFile = getLogFilePath();
    if (!fs.existsSync(logFile)) return [];

    const content = fs.readFileSync(logFile, 'utf8');
    const entries = content.trim().split('\n').filter(Boolean);
    return entries.slice(-lines).map(line => {
      try {
        return JSON.parse(line);
      } catch {
        return { raw: line };
      }
    });
  } catch (err) {
    return [{ error: err.message }];
  }
}

export function getLogStats() {
  try {
    ensureLogDirectory();
    const files = fs.readdirSync(LOG_DIR)
      .filter(f => f.startsWith('chatbot-') && f.endsWith('.log'))
      .map(f => {
        const stats = fs.statSync(path.join(LOG_DIR, f));
        return {
          file: f,
          size: stats.size,
          modified: stats.mtime,
        };
      })
      .sort((a, b) => b.modified - a.modified);

    return { files, totalFiles: files.length };
  } catch (err) {
    return { files: [], totalFiles: 0, error: err.message };
  }
}