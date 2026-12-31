import crypto from 'crypto';
import { ChatSession } from '../../models/ChatSession.js';
import { ChatMessage } from '../../models/ChatMessage.js';
import { ChatbotSettings } from '../../models/ChatbotSettings.js';
import { Setting } from '../../models/Setting.js';
import { env } from '../../config/env.js';
import { forbidden, notFound, serviceUnavailable } from '../../utils/ApiError.js';
import { generateGroundedResponse, getActiveAiInfo, streamGroundedResponse } from '../ai/aiProvider.js';
import { buildUserPromptWithHistory, retrieveRagContext } from '../rag/ragService.js';

function hashSessionToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

export async function getOrCreateChatbotSettings() {
  let settings = await ChatbotSettings.findOne({ key: 'default' });
  if (!settings) {
    settings = await ChatbotSettings.create({
      key: 'default',
      contactNumber: env.chatbotDefaultContactNumber,
      whatsappNumber: env.chatbotDefaultWhatsappNumber,
      supportEmail: env.chatbotDefaultSupportEmail,
    });
  }
  return settings;
}

export async function buildFallbackContactPayload(chatbotSettings) {
  const platformSettings = await Setting.findOne({ key: 'platform' }).select('supportPhone supportEmail platformName');
  const phone = chatbotSettings?.contactNumber || env.chatbotDefaultContactNumber || platformSettings?.supportPhone || '';
  const whatsappRaw = chatbotSettings?.whatsappNumber || env.chatbotDefaultWhatsappNumber || '';
  const whatsappDigits = whatsappRaw.replace(/[^\d]/g, '');
  const email = chatbotSettings?.supportEmail || env.chatbotDefaultSupportEmail || platformSettings?.supportEmail || '';

  return {
    contactNumber: phone,
    phoneHref: phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : '',
    whatsappNumber: whatsappRaw,
    whatsappConfigured: whatsappDigits.length >= 10,
    whatsappHref: whatsappDigits.length >= 10 ? `https://wa.me/${whatsappDigits}` : '',
    supportEmail: email,
    emailHref: email ? `mailto:${email}` : '',
    fallbackMessage:
      chatbotSettings?.fallbackMessage ||
      "I'm sorry, I couldn't find the exact information you're looking for. You can contact our team directly or submit your query below. Our team will assist you.",
  };
}

export async function createIsolatedSession({ ownerUserId = null, entryPath = '/', userAgent = '' }) {
  const sessionId = `cs_${crypto.randomUUID()}`;
  const sessionToken = crypto.randomBytes(24).toString('hex');
  const ownerTokenHash = hashSessionToken(sessionToken);

  const session = await ChatSession.create({
    sessionId,
    ownerUserId,
    ownerTokenHash,
    metadata: { entryPath: String(entryPath || '/').slice(0, 200), userAgent: String(userAgent || '').slice(0, 240) },
  });

  return { session: session.toJSON(), sessionToken };
}

export async function verifySessionOwnership({ sessionId, sessionToken, authUserId = null, role = null }) {
  const session = await ChatSession.findOne({ sessionId }).select('+ownerTokenHash');
  if (!session) {
    throw notFound('Chat session not found.', 'SESSION_NOT_FOUND');
  }

  // Admins may inspect only if explicitly needed via admin APIs, never standard user routes
  if (session.ownerUserId && authUserId && session.ownerUserId.toString() === authUserId) {
    return session;
  }

  if (sessionToken && session.ownerTokenHash === hashSessionToken(sessionToken)) {
    // Bind anonymous session to authenticated user once they sign in
    if (!session.ownerUserId && authUserId && role === 'USER') {
      session.ownerUserId = authUserId;
      await session.save();
    }
    return session;
  }

  throw forbidden('You do not have access to this chat session.', 'SESSION_FORBIDDEN');
}

export async function fetchSessionHistory(sessionId, limit = 30, page = 1) {
  const safeLimit = Math.min(Math.max(1, Number(limit) || 30), 100);
  const safePage = Math.max(1, Number(page) || 1);
  const total = await ChatMessage.countDocuments({ sessionId });
  const skip = Math.max(0, total - safePage * safeLimit);

  const messages = await ChatMessage.find({ sessionId })
    .sort({ createdAt: 1 })
    .skip(skip)
    .limit(safeLimit);

  return {
    messages: messages.map((m) => m.toJSON()),
    pagination: { page: safePage, limit: safeLimit, total, hasMore: skip > 0 },
  };
}

export async function prepareChatTurn({ session, userMessage }) {
  const chatbotSettings = await getOrCreateChatbotSettings();
  if (!chatbotSettings.enabled) {
    throw serviceUnavailable('Poojan Assistant is temporarily paused by the administrator.', 'CHATBOT_DISABLED');
  }

  const aiInfo = getActiveAiInfo();
  const maxHistory = Math.min(Math.max(2, chatbotSettings.maxHistoryMessages || env.ragMaxHistoryMessages), 20);

  const recentDocs = await ChatMessage.find({ sessionId: session.sessionId })
    .sort({ createdAt: -1 })
    .limit(maxHistory)
    .lean();
  const recentHistory = recentDocs.reverse();

  // Save user message immediately
  const userMsgDoc = await ChatMessage.create({
    sessionId: session.sessionId,
    sender: 'USER',
    content: userMessage,
  });

  session.lastActivityAt = new Date();
  session.messageCount = (session.messageCount || 0) + 1;
  await session.save();

  const fallbackContact = await buildFallbackContactPayload(chatbotSettings);

  if (!aiInfo.configured) {
    const err = serviceUnavailable(
      `AI provider (${aiInfo.provider}) is not configured yet. Please set the server-side API key in backend/.env.`,
      'AI_NOT_CONFIGURED'
    );
    throw err;
  }

  const rag = await retrieveRagContext({
    userQuery: userMessage,
    recentHistory,
    chatbotSettings,
  });

  return {
    chatbotSettings,
    aiInfo,
    userMsgDoc,
    recentHistory,
    rag,
    fallbackContact,
  };
}

export async function executeNonStreamingChat({ session, userMessage }) {
  const { aiInfo, recentHistory, rag, fallbackContact, userMsgDoc } = await prepareChatTurn({
    session,
    userMessage,
  });

  let assistantText = '';
  if (rag.shouldFallback) {
    assistantText = fallbackContact.fallbackMessage;
  } else {
    const input = buildUserPromptWithHistory({
      userQuery: userMessage,
      recentHistory,
      contextText: rag.contextText,
    });
    const generated = await generateGroundedResponse({
      systemInstruction: rag.systemInstruction,
      input,
    });
    assistantText = generated.text || fallbackContact.fallbackMessage;
  }

  const assistantMsgDoc = await ChatMessage.create({
    sessionId: session.sessionId,
    sender: 'ASSISTANT',
    content: assistantText,
    sources: rag.sources,
    confidence: rag.confidence,
    isFallback: rag.shouldFallback,
    searchEngine: rag.searchEngine,
    provider: aiInfo.provider,
    model: aiInfo.chatModel,
  });

  session.lastActivityAt = new Date();
  session.messageCount = (session.messageCount || 0) + 1;
  if (rag.sources[0]?.slug) session.lastTopicSlug = rag.sources[0].slug;
  await session.save();

  return {
    userMessage: userMsgDoc.toJSON(),
    assistantMessage: assistantMsgDoc.toJSON(),
    fallbackContact: rag.shouldFallback ? fallbackContact : null,
  };
}

export async function* executeStreamingChat({ session, userMessage, signal }) {
  const { aiInfo, recentHistory, rag, fallbackContact, userMsgDoc } = await prepareChatTurn({
    session,
    userMessage,
  });

  yield {
    event: 'meta',
    data: {
      userMessageId: userMsgDoc._id.toString(),
      sources: rag.sources,
      confidence: rag.confidence,
      isFallback: rag.shouldFallback,
      searchEngine: rag.searchEngine,
      provider: aiInfo.provider,
      model: aiInfo.chatModel,
      fallbackContact: rag.shouldFallback ? fallbackContact : null,
    },
  };

  let fullText = '';
  if (rag.shouldFallback) {
    fullText = fallbackContact.fallbackMessage;
    yield { event: 'token', data: { text: fullText } };
  } else {
    const input = buildUserPromptWithHistory({
      userQuery: userMessage,
      recentHistory,
      contextText: rag.contextText,
    });
    for await (const chunk of streamGroundedResponse({
      systemInstruction: rag.systemInstruction,
      input,
      signal,
    })) {
      if (signal?.aborted) break;
      fullText += chunk;
      yield { event: 'token', data: { text: chunk } };
    }
    if (!fullText.trim()) {
      fullText = fallbackContact.fallbackMessage;
      yield { event: 'token', data: { text: fullText } };
    }
  }

  const assistantMsgDoc = await ChatMessage.create({
    sessionId: session.sessionId,
    sender: 'ASSISTANT',
    content: fullText.trim(),
    sources: rag.sources,
    confidence: rag.confidence,
    isFallback: rag.shouldFallback,
    searchEngine: rag.searchEngine,
    provider: aiInfo.provider,
    model: aiInfo.chatModel,
  });

  session.lastActivityAt = new Date();
  session.messageCount = (session.messageCount || 0) + 1;
  if (rag.sources[0]?.slug) session.lastTopicSlug = rag.sources[0].slug;
  await session.save();

  yield {
    event: 'done',
    data: {
      assistantMessage: assistantMsgDoc.toJSON(),
      isFallback: rag.shouldFallback,
      fallbackContact: rag.shouldFallback ? fallbackContact : null,
    },
  };
}
