import crypto from 'crypto';
import { ChatSession } from '../../models/ChatSession.js';
import { ChatMessage } from '../../models/ChatMessage.js';
import { ChatbotSettings } from '../../models/ChatbotSettings.js';
import { Setting } from '../../models/Setting.js';
import { User } from '../../models/User.js';
import { env } from '../../config/env.js';
import { forbidden, notFound, serviceUnavailable } from '../../utils/ApiError.js';
import { generateGroundedResponse, getActiveAiInfo, streamGroundedResponse } from '../ai/aiProvider.js';
import { buildUserPromptWithHistory, retrieveRagContext, buildGroundedSystemInstruction } from '../rag/ragService.js';
import { AUTHENTICATED_USER_TOOLS, executeAuthenticatedUserTool, buildAuthenticatedUserSystemInstruction } from './authenticatedUserTools.js';
import { ADMIN_TOOLS, executeAdminTool, buildAdminSystemInstruction } from './adminTools.js';
import { getContextForRag, updateSessionLanguageHint, formatHistoryForPrompt, getLanguageHint } from './conversationMemory.js';
import { classifyIntent, generateIntentResponse, detectLanguage, INTENT_TYPES } from './intentClassifier.js';
import { chatLogger } from './chatLogger.js';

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
  const maxHistoryMessages = Math.min(Math.max(2, chatbotSettings.maxHistoryMessages || env.ragMaxHistoryMessages), 20);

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

  // Get optimized conversation history with token budgeting
  const { recentHistory, historyTokens, wasSummarized, summary, messageCount } = await getContextForRag(
    session.sessionId,
    userMessage,
    {
      maxHistoryMessages,
      maxHistoryTokens: 3000,
    }
  );

  // Update language hint based on recent messages
  const languageHint = await getLanguageHint(session.sessionId);
  if (languageHint !== 'auto' && session.languageHint !== languageHint) {
    await updateSessionLanguageHint(session.sessionId, languageHint);
  }

  // CLASSIFY INTENT BEFORE RAG RETRIEVAL
  // This prevents greetings, farewells, thanks from triggering fallback contact form
  const intentResult = classifyIntent(userMessage, recentHistory);

  // Update session language hint from current message if needed
  const detectedLanguage = detectLanguage(userMessage);
  if (detectedLanguage !== 'auto' && session.languageHint !== detectedLanguage) {
    await updateSessionLanguageHint(session.sessionId, detectedLanguage);
  }

  // For non-RAG intents, generate natural response directly
  if (!intentResult.shouldUseRag) {
    const intentResponse = generateIntentResponse(intentResult.intent, detectedLanguage);

    // Create a minimal RAG result for non-RAG intents
    const rag = {
      shouldFallback: false,
      confidence: intentResult.confidence,
      searchEngine: 'intent_classifier',
      sources: [],
      contextText: '',
      systemInstruction: buildGroundedSystemInstruction({
        assistantName: chatbotSettings?.assistantName || 'Poojan Assistant',
        fallbackMessage: chatbotSettings?.fallbackMessage || "I'm sorry, I couldn't find the exact information you're looking for.",
        allowGeneralKnowledge: Boolean(chatbotSettings?.allowGeneralKnowledge),
      }),
      intentResponse,
      intent: intentResult.intent,
      requiresHumanSupport: intentResult.requiresHumanSupport,
      showContactForm: intentResult.showContactForm,
    };

    // Check if user is admin (need to fetch user to get role)
    let isAdmin = false;
    let authUser = null;
    if (session.ownerUserId) {
      authUser = await User.findById(session.ownerUserId).select('role').lean();
      isAdmin = authUser?.role === 'ADMIN';
    }

    const isAuthenticated = Boolean(session.ownerUserId);
    const authInstruction = buildAuthenticatedUserSystemInstruction(isAuthenticated);
    const adminInstruction = buildAdminSystemInstruction(isAdmin);
    const fullSystemInstruction = rag.systemInstruction + authInstruction + adminInstruction;

    // Add conversation summary if available
    let finalSystemInstruction = fullSystemInstruction;
    if (wasSummarized && summary) {
      finalSystemInstruction += `\n\n<conversation_summary>${summary}</conversation_summary>`;
    }

    return {
      chatbotSettings,
      aiInfo,
      userMsgDoc,
      recentHistory,
      rag: { ...rag, systemInstruction: finalSystemInstruction, intentResponse },
      fallbackContact,
      isAuthenticated,
      isAdmin,
      authUser,
      conversationMeta: {
        historyTokens,
        wasSummarized,
        messageCount,
        languageHint: detectedLanguage,
      },
    };
  }

  // For RAG intents, proceed with normal RAG retrieval
  const rag = await retrieveRagContext({
    userQuery: userMessage,
    recentHistory,
    chatbotSettings,
  });

  // Check if user is admin (need to fetch user to get role)
  let isAdmin = false;
  let authUser = null;
  if (session.ownerUserId) {
    authUser = await User.findById(session.ownerUserId).select('role').lean();
    isAdmin = authUser?.role === 'ADMIN';
  }

  // Build system instruction with authenticated user and admin capabilities
  const isAuthenticated = Boolean(session.ownerUserId);
  const baseInstruction = rag.systemInstruction;
  const authInstruction = buildAuthenticatedUserSystemInstruction(isAuthenticated);
  const adminInstruction = buildAdminSystemInstruction(isAdmin);
  let fullSystemInstruction = baseInstruction + authInstruction + adminInstruction;

  // Add conversation summary if available
  if (wasSummarized && summary) {
    fullSystemInstruction += `\n\n<conversation_summary>${summary}</conversation_summary>`;
  }

  return {
    chatbotSettings,
    aiInfo,
    userMsgDoc,
    recentHistory,
    rag: { ...rag, systemInstruction: fullSystemInstruction },
    fallbackContact,
    isAuthenticated,
    isAdmin,
    authUser,
    conversationMeta: {
      historyTokens,
      wasSummarized,
      messageCount,
      languageHint: detectedLanguage,
    },
  };
}

export async function executeNonStreamingChat({ session, userMessage }) {
  const startTime = Date.now();
  const { aiInfo, recentHistory, rag, fallbackContact, userMsgDoc, isAuthenticated, isAdmin, authUser, conversationMeta } = await prepareChatTurn({
    session,
    userMessage,
  });

  let assistantText = '';
  let functionCalls = [];

  // Handle intent-based responses (greetings, farewells, thanks, general conversation)
  if (rag.intentResponse) {
    assistantText = rag.intentResponse;
  } else if (rag.shouldFallback) {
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
      isAuthenticated,
      isAdmin,
    });

    // Handle function calls if present (both user and admin tools)
    if (generated.functionCalls && generated.functionCalls.length > 0) {
      functionCalls = generated.functionCalls;

      // Execute function calls
      const functionResults = [];
      for (const call of functionCalls) {
        const callStart = Date.now();
        try {
          // Try admin tools first if user is admin, otherwise user tools
          let result;
          if (isAdmin) {
            result = await executeAdminTool(call.name, call.args, session, authUser);
          } else {
            result = await executeAuthenticatedUserTool(call.name, call.args, session);
          }
          functionResults.push({ name: call.name, result });
          chatLogger.logFunctionCall(session.sessionId, call.name, call.args, true, Date.now() - callStart);
        } catch (err) {
          chatLogger.logFunctionCall(session.sessionId, call.name, call.args, false, Date.now() - callStart, err);
          functionResults.push({ name: call.name, result: { success: false, error: err.message } });
        }
      }

      // Make a follow-up call with function results
      const functionResultsText = functionResults.map((fr) =>
        `Function ${fr.name} returned: ${JSON.stringify(fr.result)}`
      ).join('\n');

      const followUpInput = `${input}\n\nFunction results:\n${functionResultsText}\n\nPlease provide a complete response to the user incorporating these results.`;

      const followUp = await generateGroundedResponse({
        systemInstruction: rag.systemInstruction,
        input: followUpInput,
        isAuthenticated: false, // Don't allow recursive function calls
        isAdmin: false,
      });

      assistantText = followUp.text || fallbackContact.fallbackMessage;
    } else {
      assistantText = generated.text || fallbackContact.fallbackMessage;
    }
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
    intent: rag.intent,
    requiresHumanSupport: rag.requiresHumanSupport,
    showContactForm: rag.showContactForm,
  });

  session.lastActivityAt = new Date();
  session.messageCount = (session.messageCount || 0) + 1;
  if (rag.sources[0]?.slug) session.lastTopicSlug = rag.sources[0].slug;
  await session.save();

  const totalLatency = Date.now() - startTime;
  chatLogger.logChatEvent('response_generated', session.sessionId, {
    userMessage: userMessage.slice(0, 200),
    responseLength: assistantText.length,
    confidence: rag.confidence,
    isFallback: rag.shouldFallback,
    searchEngine: rag.searchEngine,
    provider: aiInfo.provider,
    model: aiInfo.chatModel,
    functionCallsCount: functionCalls.length,
    totalLatencyMs: totalLatency,
    historyTokens: conversationMeta?.historyTokens,
    wasSummarized: conversationMeta?.wasSummarized,
    intent: rag.intent,
  });

  return {
    userMessage: userMsgDoc.toJSON(),
    assistantMessage: assistantMsgDoc.toJSON(),
    fallbackContact: rag.shouldFallback ? fallbackContact : (rag.showContactForm ? fallbackContact : null),
  };
}

export async function* executeStreamingChat({ session, userMessage, signal }) {
  const startTime = Date.now();
  const { aiInfo, recentHistory, rag, fallbackContact, userMsgDoc, isAuthenticated, isAdmin, authUser, conversationMeta } = await prepareChatTurn({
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
      fallbackContact: rag.shouldFallback ? fallbackContact : (rag.showContactForm ? fallbackContact : null),
      intent: rag.intent,
      requiresHumanSupport: rag.requiresHumanSupport,
      showContactForm: rag.showContactForm,
    },
  };

  let fullText = '';
  let functionCalls = [];
  let pendingFunctionCalls = [];

  // Handle intent-based responses (greetings, farewells, thanks, general conversation)
  if (rag.intentResponse) {
    fullText = rag.intentResponse;
    yield { event: 'token', data: { text: fullText } };
  } else if (rag.shouldFallback) {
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
      isAuthenticated,
      isAdmin,
      signal,
    })) {
      if (signal?.aborted) break;

      // Handle different chunk types from the new streaming API
      if (chunk.type === 'text') {
        fullText += chunk.text;
        yield { event: 'token', data: { text: chunk.text } };
      } else if (chunk.type === 'function_calls' || chunk.type === 'function_call_delta') {
        // Collect function calls
        const calls = chunk.functionCalls || (chunk.toolCall ? [chunk.toolCall] : []);
        for (const call of calls) {
          if (call.name && (call.args || call.arguments)) {
            pendingFunctionCalls.push({
              name: call.name,
              args: call.args || JSON.parse(call.arguments || '{}'),
              id: call.id,
            });
          }
        }
      } else if (chunk.type === 'done_with_function_calls') {
        // Function calls complete, execute them
        functionCalls = [...functionCalls, ...pendingFunctionCalls];
        pendingFunctionCalls = [];

        // Execute function calls and get results
        for (const call of functionCalls) {
          const callStart = Date.now();
          try {
            // Try admin tools first if user is admin, otherwise user tools
            let result;
            if (isAdmin) {
              result = await executeAdminTool(call.name, call.args, session, authUser);
            } else {
              result = await executeAuthenticatedUserTool(call.name, call.args, session);
            }
            chatLogger.logFunctionCall(session.sessionId, call.name, call.args, true, Date.now() - callStart);
            // Yield function result for the model to use
            yield {
              event: 'function_result',
              data: {
                name: call.name,
                result,
                callId: call.id,
              },
            };
          } catch (err) {
            chatLogger.logFunctionCall(session.sessionId, call.name, call.args, false, Date.now() - callStart, err);
            yield {
              event: 'function_result',
              data: {
                name: call.name,
                result: { success: false, error: err.message },
                callId: call.id,
              },
            };
          }
        }

        // Make a second call to get the final response with function results
        if (functionCalls.length > 0) {
          const functionResultsText = functionCalls.map((call) => {
            // We need to include the results in a follow-up
            return `Function ${call.name} returned: ${JSON.stringify(call.args)}`;
          }).join('\n');

          // Stream the final response incorporating function results
          const followUpInput = `${input}\n\nFunction results:\n${functionResultsText}\n\nPlease provide a complete response to the user incorporating these results.`;

          for await (const followUpChunk of streamGroundedResponse({
            systemInstruction: rag.systemInstruction,
            input: followUpInput,
            isAuthenticated: false, // Don't allow recursive function calls
            isAdmin: false,
            signal,
          })) {
            if (signal?.aborted) break;
            if (followUpChunk.type === 'text') {
              fullText += followUpChunk.text;
              yield { event: 'token', data: { text: followUpChunk.text } };
            }
          }
        }
      } else if (typeof chunk === 'string') {
        // Backward compatibility
        fullText += chunk;
        yield { event: 'token', data: { text: chunk } };
      }
    }

    // Handle legacy non-structured streaming (fallback)
    if (!fullText.trim() && functionCalls.length === 0) {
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
    intent: rag.intent,
    requiresHumanSupport: rag.requiresHumanSupport,
    showContactForm: rag.showContactForm,
  });

  session.lastActivityAt = new Date();
  session.messageCount = (session.messageCount || 0) + 1;
  if (rag.sources[0]?.slug) session.lastTopicSlug = rag.sources[0].slug;
  await session.save();

  const totalLatency = Date.now() - startTime;
  chatLogger.logChatEvent('response_generated', session.sessionId, {
    userMessage: userMessage.slice(0, 200),
    responseLength: fullText.length,
    confidence: rag.confidence,
    isFallback: rag.shouldFallback,
    searchEngine: rag.searchEngine,
    provider: aiInfo.provider,
    model: aiInfo.chatModel,
    functionCallsCount: functionCalls.length,
    totalLatencyMs: totalLatency,
    historyTokens: conversationMeta?.historyTokens,
    wasSummarized: conversationMeta?.wasSummarized,
    intent: rag.intent,
  });

  yield {
    event: 'done',
    data: {
      assistantMessage: assistantMsgDoc.toJSON(),
      isFallback: rag.shouldFallback,
      fallbackContact: rag.shouldFallback ? fallbackContact : (rag.showContactForm ? fallbackContact : null),
    },
  };
}
