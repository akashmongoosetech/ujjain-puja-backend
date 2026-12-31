import { env } from '../../config/env.js';
import { ChatKnowledge } from '../../models/ChatKnowledge.js';

let detectedSearchEngine = 'unknown';

export function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function getDetectedSearchEngine() {
  return detectedSearchEngine;
}

/**
 * Performs semantic search using MongoDB Atlas Vector Search ($vectorSearch).
 * Falls back transparently to cosine similarity over active ChatKnowledge vectors
 * if running against a non-Atlas MongoDB instance (when RAG_ENABLE_COSINE_FALLBACK=true).
 */
export async function searchSimilarKnowledge({
  queryVector,
  limit = env.ragMaxContextDocs,
  embeddingModel = '',
  sourceTypes = [],
}) {
  if (!Array.isArray(queryVector) || queryVector.length === 0) {
    return { results: [], searchEngine: 'none' };
  }

  const filter = { isActive: true, syncStatus: 'INDEXED' };
  if (embeddingModel) filter.embeddingModel = embeddingModel;
  if (Array.isArray(sourceTypes) && sourceTypes.length > 0) {
    filter.sourceType = { $in: sourceTypes };
  }

  // Primary path: MongoDB Atlas Vector Search
  try {
    const pipeline = [
      {
        $vectorSearch: {
          index: env.vectorSearchIndexName,
          path: 'embedding',
          queryVector,
          numCandidates: Math.max(env.vectorSearchNumCandidates, limit * 8),
          limit,
          filter,
        },
      },
      {
        $project: {
          sourceType: 1,
          sourceId: 1,
          sourceUpdatedAt: 1,
          title: 1,
          slug: 1,
          href: 1,
          content: 1,
          metadata: 1,
          embeddingModel: 1,
          score: { $meta: 'vectorSearchScore' },
        },
      },
    ];

    const docs = await ChatKnowledge.aggregate(pipeline);
    detectedSearchEngine = 'atlas_vector_search';
    return { results: docs, searchEngine: 'atlas_vector_search' };
  } catch (err) {
    const msg = String(err?.message || '');
    const isUnsupportedStage =
      /\$vectorSearch|PlanExecutor|search index|not supported|unrecognized pipeline stage|CommandNotFound|Atlas/i.test(
        msg
      );

    if (!isUnsupportedStage || !env.ragEnableCosineFallback) {
      throw err;
    }

    console.warn(
      `[VECTOR-SEARCH] Atlas $vectorSearch unavailable (${msg.slice(0, 120)}). Using cosine similarity fallback over active ChatKnowledge vectors.`
    );
  }

  // Compatibility fallback for self-hosted / local MongoDB without Atlas Search
  const candidates = await ChatKnowledge.find({
    ...filter,
    embeddingDimensions: queryVector.length,
  })
    .select('sourceType sourceId sourceUpdatedAt title slug href content metadata embeddingModel embedding')
    .limit(500)
    .lean();

  const scored = candidates
    .map((doc) => {
      const score = cosineSimilarity(queryVector, doc.embedding);
      const { embedding: _drop, ...safeDoc } = doc;
      return { ...safeDoc, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  detectedSearchEngine = 'cosine_fallback';
  return { results: scored, searchEngine: 'cosine_fallback' };
}
