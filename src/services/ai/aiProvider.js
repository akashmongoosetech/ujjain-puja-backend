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
import { AUTHENTICATED_USER_TOOLS } from '../chatbot/authenticatedUserTools.js';
import { ADMIN_TOOLS } from '../chatbot/adminTools.js';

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

export function getAvailableTools(isAuthenticated = false, isAdmin = false) {
  if (!isAuthenticated) return [];
  const tools = [...AUTHENTICATED_USER_TOOLS];
  if (isAdmin) {
    tools.push(...ADMIN_TOOLS);
  }
  return tools;
}

export async function generateGroundedResponse(params) {
  const tools = getAvailableTools(params.isAuthenticated, params.isAdmin);
  if (getActiveProviderName() === 'openai') {
    return openAiGenerateText({ ...params, tools });
  }
  return geminiGenerateText({ ...params, tools });
}

export async function* streamGroundedResponse(params) {
  const tools = getAvailableTools(params.isAuthenticated, params.isAdmin);
  if (getActiveProviderName() === 'openai') {
    yield* openAiStreamText({ ...params, tools });
    return;
  }
  yield* geminiStreamText({ ...params, tools });
}

export async function embedTextsWithProvider(texts) {
  if (getActiveProviderName() === 'openai') {
    return openAiEmbedTexts(texts);
  }
  return geminiEmbedTexts(texts);
}
