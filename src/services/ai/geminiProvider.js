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

export async function geminiGenerateText({ systemInstruction, input, tools, signal }) {
  const ai = getClient();
  const contents = [
    { role: 'user', parts: [{ text: input }] },
  ];

  const config = {
    system_instruction: systemInstruction,
    generation_config: { thinking_level: 'low', temperature: 0.2 },
  };

  if (tools && tools.length > 0) {
    config.tools = [{ functionDeclarations: tools }];
  }

  const result = await ai.models.generateContent({
    model: env.geminiChatModel,
    contents,
    config,
  }, signal ? { signal } : undefined);

  // Handle function calls
  if (result.functionCalls && result.functionCalls.length > 0) {
    return {
      text: '',
      functionCalls: result.functionCalls,
      model: env.geminiChatModel,
      provider: 'gemini',
    };
  }

  return {
    text: (result.text || '').trim(),
    model: env.geminiChatModel,
    provider: 'gemini',
  };
}

export async function* geminiStreamText({ systemInstruction, input, tools, signal }) {
  const ai = getClient();
  const contents = [
    { role: 'user', parts: [{ text: input }] },
  ];

  const config = {
    system_instruction: systemInstruction,
    generation_config: { thinking_level: 'low', temperature: 0.2 },
  };

  if (tools && tools.length > 0) {
    config.tools = [{ functionDeclarations: tools }];
  }

  const stream = await ai.models.generateContentStream({
    model: env.geminiChatModel,
    contents,
    config,
  }, signal ? { signal } : undefined);

  let hasFunctionCalls = false;
  for await (const chunk of stream) {
    if (signal?.aborted) break;

    if (chunk.functionCalls && chunk.functionCalls.length > 0) {
      hasFunctionCalls = true;
      yield { type: 'function_calls', functionCalls: chunk.functionCalls };
      continue;
    }

    if (chunk.text) {
      yield { type: 'text', text: chunk.text };
    }
  }

  if (hasFunctionCalls) {
    yield { type: 'done_with_function_calls' };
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
