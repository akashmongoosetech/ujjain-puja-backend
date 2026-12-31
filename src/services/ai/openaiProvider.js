import { env } from '../../config/env.js';

function ensureOpenAiKey() {
  if (!env.openaiApiKey) {
    const err = new Error('OPENAI_API_KEY is not configured on the backend server.');
    err.statusCode = 503;
    err.code = 'AI_NOT_CONFIGURED';
    throw err;
  }
  return env.openaiApiKey;
}

export function isOpenAiConfigured() {
  return Boolean(env.openaiApiKey && env.openaiApiKey.trim().length > 0);
}

export async function openAiGenerateText({ systemInstruction, input, signal }) {
  const apiKey = ensureOpenAiKey();
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: env.openaiChatModel,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: typeof input === 'string' ? input : JSON.stringify(input) },
      ],
      max_tokens: 900,
    }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    const err = new Error(`OpenAI request failed (${response.status}): ${body.slice(0, 200)}`);
    err.statusCode = response.status === 429 ? 429 : 502;
    throw err;
  }

  const data = await response.json();
  return {
    text: (data?.choices?.[0]?.message?.content || '').trim(),
    model: env.openaiChatModel,
    provider: 'openai',
  };
}

export async function* openAiStreamText({ systemInstruction, input, signal }) {
  const apiKey = ensureOpenAiKey();
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: env.openaiChatModel,
      stream: true,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: typeof input === 'string' ? input : JSON.stringify(input) },
      ],
      max_tokens: 900,
    }),
  });

  if (!response.ok || !response.body) {
    const body = await response.text().catch(() => '');
    const err = new Error(`OpenAI stream failed (${response.status}): ${body.slice(0, 200)}`);
    err.statusCode = response.status === 429 ? 429 : 502;
    throw err;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    if (signal?.aborted) break;
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payload = trimmed.slice(5).trim();
      if (payload === '[DONE]') return;
      try {
        const parsed = JSON.parse(payload);
        const token = parsed?.choices?.[0]?.delta?.content;
        if (token) yield token;
      } catch {
        // Skip malformed chunk
      }
    }
  }
}

export async function openAiEmbedTexts(texts) {
  const apiKey = ensureOpenAiKey();
  if (!Array.isArray(texts) || texts.length === 0) return [];
  const response = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: env.openaiEmbeddingModel,
      input: texts.map((t) => String(t || '')),
    }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`OpenAI embedding failed (${response.status}): ${body.slice(0, 200)}`);
  }
  const data = await response.json();
  return (data?.data || []).map((item) => Array.from(item?.embedding || []));
}
