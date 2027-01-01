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

export async function openAiGenerateText({ systemInstruction, input, tools, signal }) {
  const apiKey = ensureOpenAiKey();
  const body = {
    model: env.openaiChatModel,
    messages: [
      { role: 'system', content: systemInstruction },
      { role: 'user', content: typeof input === 'string' ? input : JSON.stringify(input) },
    ],
    max_tokens: 900,
    temperature: 0.2,
  };

  if (tools && tools.length > 0) {
    body.tools = tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));
    body.tool_choice = 'auto';
  }

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    const err = new Error(`OpenAI request failed (${response.status}): ${body.slice(0, 200)}`);
    err.statusCode = response.status === 429 ? 429 : 502;
    throw err;
  }

  const data = await response.json();
  const message = data?.choices?.[0]?.message;

  if (message?.tool_calls && message.tool_calls.length > 0) {
    return {
      text: '',
      functionCalls: message.tool_calls.map((tc) => ({
        name: tc.function.name,
        args: JSON.parse(tc.function.arguments),
        id: tc.id,
      })),
      model: env.openaiChatModel,
      provider: 'openai',
    };
  }

  return {
    text: (message?.content || '').trim(),
    model: env.openaiChatModel,
    provider: 'openai',
  };
}

export async function* openAiStreamText({ systemInstruction, input, tools, signal }) {
  const apiKey = ensureOpenAiKey();
  const body = {
    model: env.openaiChatModel,
    stream: true,
    messages: [
      { role: 'system', content: systemInstruction },
      { role: 'user', content: typeof input === 'string' ? input : JSON.stringify(input) },
    ],
    max_tokens: 900,
    temperature: 0.2,
  };

  if (tools && tools.length > 0) {
    body.tools = tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));
    body.tool_choice = 'auto';
  }

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok || !response.body) {
    const bodyText = await response.text().catch(() => '');
    const err = new Error(`OpenAI stream failed (${response.status}): ${bodyText.slice(0, 200)}`);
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
        const delta = parsed?.choices?.[0]?.delta;
        if (delta?.tool_calls && delta.tool_calls.length > 0) {
          for (const tc of delta.tool_calls) {
            yield { type: 'function_call_delta', toolCall: tc };
          }
        }
        if (delta?.content) {
          yield { type: 'text', text: delta.content };
        }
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
