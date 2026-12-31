import { GoogleGenAI } from '@google/genai';
import { env } from '../../config/env.js';

let cachedClient = null;

function getClient() {
  if (!env.geminiApiKey) {
    const err = new Error('GEMINI_API_KEY is not configured on the backend server.');
    err.statusCode = 503;
    err.code = 'AI_NOT_CONFIGURED';
    throw err;
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey: env.geminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

export function isGeminiConfigured() {
  return Boolean(env.geminiApiKey && env.geminiApiKey.trim().length > 0);
}

export async function geminiGenerateText({ systemInstruction, input, signal }) {
  const ai = getClient();
  const interaction = await ai.interactions.create(
    {
      model: env.geminiChatModel,
      input,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'low' },
      store: false,
    },
    signal ? { signal } : undefined
  );
  return {
    text: (interaction.output_text || '').trim(),
    model: env.geminiChatModel,
    provider: 'gemini',
  };
}

export async function* geminiStreamText({ systemInstruction, input, signal }) {
  const ai = getClient();
  const stream = await ai.interactions.create(
    {
      model: env.geminiChatModel,
      input,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'low' },
      stream: true,
      store: false,
    },
    signal ? { signal } : undefined
  );

  for await (const event of stream) {
    if (signal?.aborted) break;
    if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
      yield event.delta.text;
    }
  }
}

export async function geminiEmbedTexts(texts) {
  const ai = getClient();
  if (!Array.isArray(texts) || texts.length === 0) return [];
  const result = await ai.models.embedContent({
    model: env.geminiEmbeddingModel,
    contents: texts.map((t) => String(t || '')),
  });
  const embeddings = result?.embeddings || [];
  return embeddings.map((item) => Array.from(item?.values || []));
}
