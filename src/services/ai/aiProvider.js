import { env } from '../../config/env.js';
import {
  geminiEmbedTexts,
  geminiGenerateText,
  geminiStreamText,
  isGeminiConfigured,
} from './geminiProvider.js';
import {
  isOpenAiConfigured,
  openAiEmbedTexts,
  openAiGenerateText,
  openAiStreamText,
} from './openaiProvider.js';

export function getActiveProviderName() {
  return env.aiProvider === 'openai' ? 'openai' : 'gemini';
}

export function getActiveAiInfo() {
  const provider = getActiveProviderName();
  if (provider === 'openai') {
    return {
      provider: 'openai',
      configured: isOpenAiConfigured(),
      chatModel: env.openaiChatModel,
      embeddingModel: env.openaiEmbeddingModel,
    };
  }
  return {
    provider: 'gemini',
    configured: isGeminiConfigured(),
    chatModel: env.geminiChatModel,
    embeddingModel: env.geminiEmbeddingModel,
  };
}

export function isAiConfigured() {
  return getActiveAiInfo().configured;
}

export async function generateGroundedResponse(params) {
  if (getActiveProviderName() === 'openai') {
    return openAiGenerateText(params);
  }
  return geminiGenerateText(params);
}

export async function* streamGroundedResponse(params) {
  if (getActiveProviderName() === 'openai') {
    yield* openAiStreamText(params);
    return;
  }
  yield* geminiStreamText(params);
}

export async function embedTextsWithProvider(texts) {
  if (getActiveProviderName() === 'openai') {
    return openAiEmbedTexts(texts);
  }
  return geminiEmbedTexts(texts);
}
