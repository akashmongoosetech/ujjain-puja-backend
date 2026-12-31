import crypto from 'crypto';
import { embedTextsWithProvider, getActiveAiInfo } from '../ai/aiProvider.js';

const CACHE_MAX_ENTRIES = 200;
const CACHE_TTL_MS = 15 * 60 * 1000;
const queryEmbeddingCache = new Map();

export function computeContentHash(text) {
  return crypto
    .createHash('sha256')
    .update(String(text || '').replace(/\s+/g, ' ').trim())
    .digest('hex');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withRetry(fn, retries = 2) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const isNonRetryable = err?.code === 'AI_NOT_CONFIGURED' || err?.statusCode === 400 || err?.statusCode === 403;
      if (isNonRetryable || attempt === retries) break;
      await sleep(300 * 2 ** attempt);
    }
  }
  throw lastError;
}

function pruneCache() {
  const now = Date.now();
  for (const [key, entry] of queryEmbeddingCache.entries()) {
    if (now - entry.ts > CACHE_TTL_MS) {
      queryEmbeddingCache.delete(key);
    }
  }
  while (queryEmbeddingCache.size > CACHE_MAX_ENTRIES) {
    const oldestKey = queryEmbeddingCache.keys().next().value;
    if (!oldestKey) break;
    queryEmbeddingCache.delete(oldestKey);
  }
}

export async function embedQueryText(query) {
  const normalized = String(query || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const { embeddingModel } = getActiveAiInfo();
  const cacheKey = `${embeddingModel}:${normalized}`;

  const cached = queryEmbeddingCache.get(cacheKey);
  if (cached && Date.now() - cached.ts <= CACHE_TTL_MS) {
    return { vector: cached.vector, model: embeddingModel, cacheHit: true };
  }

  const vectors = await withRetry(() => embedTextsWithProvider([query]));
  const vector = vectors[0] || [];
  if (vector.length > 0) {
    queryEmbeddingCache.set(cacheKey, { vector, ts: Date.now() });
    pruneCache();
  }
  return { vector, model: embeddingModel, cacheHit: false };
}

export async function embedDocumentText(text) {
  const { embeddingModel } = getActiveAiInfo();
  const vectors = await withRetry(() => embedTextsWithProvider([text]));
  const vector = vectors[0] || [];
  return {
    vector,
    model: embeddingModel,
    dimensions: vector.length,
  };
}

export async function embedDocumentBatch(texts, batchSize = 12) {
  const { embeddingModel } = getActiveAiInfo();
  const results = [];
  for (let i = 0; i < texts.length; i += batchSize) {
    const slice = texts.slice(i, i + batchSize);
    const vectors = await withRetry(() => embedTextsWithProvider(slice));
    for (const vector of vectors) {
      results.push({
        vector,
        model: embeddingModel,
        dimensions: vector.length,
      });
    }
  }
  return results;
}

export function clearEmbeddingCache() {
  queryEmbeddingCache.clear();
}
