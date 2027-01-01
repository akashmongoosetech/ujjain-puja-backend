import crypto from 'crypto';
import { CustomerQuery } from '../models/CustomerQuery.js';
import { Notification } from '../models/Notification.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getActiveAiInfo } from '../services/ai/aiProvider.js';
import { sendCustomerQueryConfirmationEmail } from '../services/emailService.js';
import {
  buildFallbackContactPayload,
  createIsolatedSession,
  executeNonStreamingChat,
  executeStreamingChat,
  fetchSessionHistory,
  getOrCreateChatbotSettings,
  verifySessionOwnership,
} from '../services/chatbot/chatService.js';
import { getKnowledgeStatus, runIncrementalFullSync } from '../services/rag/knowledgeSyncService.js';
import { getChatbotHealth as getHealth, getChatbotReadiness as getReadiness, getChatbotLiveness as getLiveness } from '../services/chatbot/healthService.js';

function getSessionTokenFromRequest(req) {
  return (
    req.headers['x-chat-session-token'] ||
    req.body?.sessionToken ||
    req.query?.sessionToken ||
    ''
  );
}

function generateQueryReferenceId() {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `QRY-${datePart}-${randPart}`;
}

export const getPublicChatbotSettings = asyncHandler(async (_req, res) => {
  const settings = await getOrCreateChatbotSettings();
  const contact = await buildFallbackContactPayload(settings);
  const ai = getActiveAiInfo();

  res.json({
    success: true,
    data: {
      enabled: settings.enabled,
      assistantName: settings.assistantName,
      welcomeMessage: settings.welcomeMessage,
      fallbackMessage: contact.fallbackMessage,
      contactNumber: contact.contactNumber,
      phoneHref: contact.phoneHref,
      whatsappNumber: contact.whatsappNumber,
      whatsappConfigured: contact.whatsappConfigured,
      whatsappHref: contact.whatsappHref,
      supportEmail: contact.supportEmail,
      emailHref: contact.emailHref,
      suggestedQuestions: settings.suggestedQuestions,
      aiAvailable: ai.configured,
    },
  });
});

export const createChatSession = asyncHandler(async (req, res) => {
  const { session, sessionToken } = await createIsolatedSession({
    ownerUserId: req.auth?.role === 'USER' ? req.auth.id : null,
    entryPath: req.body?.entryPath || '/',
    userAgent: req.headers['user-agent'] || '',
  });
  res.status(201).json({
    success: true,
    data: {
      session,
      sessionToken,
    },
  });
});

export const getChatSessionMessages = asyncHandler(async (req, res) => {
  const session = await verifySessionOwnership({
    sessionId: req.params.sessionId,
    sessionToken: getSessionTokenFromRequest(req),
    authUserId: req.auth?.role === 'USER' ? req.auth.id : null,
    role: req.auth?.role || null,
  });

  const result = await fetchSessionHistory(session.sessionId, req.query.limit, req.query.page);
  res.json({
    success: true,
    data: result.messages,
    pagination: result.pagination,
  });
});

export const sendChatMessage = asyncHandler(async (req, res) => {
  const session = await verifySessionOwnership({
    sessionId: req.body.sessionId,
    sessionToken: getSessionTokenFromRequest(req),
    authUserId: req.auth?.role === 'USER' ? req.auth.id : null,
    role: req.auth?.role || null,
  });

  const result = await executeNonStreamingChat({
    session,
    userMessage: String(req.body.message || '').trim(),
  });

  res.json({ success: true, data: result });
});

export const streamChatMessage = asyncHandler(async (req, res) => {
  const session = await verifySessionOwnership({
    sessionId: req.body.sessionId,
    sessionToken: getSessionTokenFromRequest(req),
    authUserId: req.auth?.role === 'USER' ? req.auth.id : null,
    role: req.auth?.role || null,
  });

  const controller = new AbortController();
  req.on('close', () => {
    controller.abort();
  });

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const writeSse = (event, data) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  try {
    for await (const packet of executeStreamingChat({
      session,
      userMessage: String(req.body.message || '').trim(),
      signal: controller.signal,
    })) {
      if (controller.signal.aborted) break;
      writeSse(packet.event, packet.data);
    }
  } catch (err) {
    console.error('[CHAT-STREAM] Error:', err.message);
    writeSse('error', {
      code: err.code || 'STREAM_ERROR',
      message: err.message || 'Unable to generate a response right now. Please try again.',
    });
  } finally {
    if (!res.writableEnded) res.end();
  }
});

export const submitCustomerQuery = asyncHandler(async (req, res) => {
  const referenceId = generateQueryReferenceId();
  const doc = await CustomerQuery.create({
    referenceId,
    fullName: String(req.body.fullName).trim(),
    email: String(req.body.email).trim().toLowerCase(),
    mobile: String(req.body.mobile).trim(),
    query: String(req.body.query).trim(),
    additionalDetails: String(req.body.additionalDetails || '').trim(),
    sessionId: String(req.body.sessionId || '').trim(),
    ownerUserId: req.auth?.role === 'USER' ? req.auth.id : null,
    status: 'PENDING',
    source: 'CHATBOT_FALLBACK',
  });

  // Notify admins inside the existing Notification collection
  await Notification.create({
    recipientRole: 'ADMIN',
    recipientId: 'ALL_ADMINS',
    title: `New Chatbot Query: ${referenceId}`,
    message: `${doc.fullName} submitted a query: "${doc.query.slice(0, 120)}"`,
  }).catch(() => {});

  // Best-effort confirmation email (if SMTP is configured)
  sendCustomerQueryConfirmationEmail({ to: doc.email, queryDoc: doc }).catch(() => {});

  res.status(201).json({
    success: true,
    message:
      'Thank you for contacting us! Your query has been submitted successfully. Our team will get back to you soon.',
    data: doc.toJSON(),
  });
});

export const triggerKnowledgeSync = asyncHandler(async (req, res) => {
  const forceReindex = req.body?.forceReindex === true;
  const result = await runIncrementalFullSync({ forceReindex });
  res.json({
    success: true,
    message: result.summaryText,
    data: result,
  });
});

export const getKnowledgeSyncStatus = asyncHandler(async (_req, res) => {
  const status = await getKnowledgeStatus();
  res.json({ success: true, data: status });
});

export const getChatbotHealth = asyncHandler(async (_req, res) => {
  const health = await getHealth();
  const statusCode = health.status === 'healthy' ? 200 : health.status === 'degraded' ? 200 : 503;
  res.status(statusCode).json({
    success: health.status !== 'unhealthy',
    data: health,
  });
});

export const getChatbotReadiness = asyncHandler(async (_req, res) => {
  const readiness = await getReadiness();
  const statusCode = readiness.ready ? 200 : 503;
  res.status(statusCode).json({
    success: readiness.ready,
    data: readiness,
  });
});

export const getChatbotLiveness = asyncHandler(async (_req, res) => {
  const liveness = await getLiveness();
  const statusCode = liveness.alive ? 200 : 503;
  res.status(statusCode).json({
    success: liveness.alive,
    data: liveness,
  });
});
