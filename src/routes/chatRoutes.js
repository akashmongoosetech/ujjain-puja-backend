import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  createChatSession,
  getChatSessionMessages,
  getKnowledgeSyncStatus,
  getPublicChatbotSettings,
  sendChatMessage,
  streamChatMessage,
  submitCustomerQuery,
  triggerKnowledgeSync,
  getChatbotHealth,
  getChatbotReadiness,
  getChatbotLiveness,
} from '../controllers/chatController.js';
import { authenticate, authorize, optionalAuthenticate } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import { chatMessageValidators, submitQueryValidators } from '../validators/chatValidators.js';

const router = Router();

const chatMessageLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many chat messages sent. Please pause briefly and try again.' },
});

const querySubmitLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many query submissions. Please try again in a few minutes.' },
});

// Public chatbot configuration (safe subset only)
router.get('/settings', getPublicChatbotSettings);

// Session lifecycle (optionally bound to authenticated devotee)
router.post('/sessions', optionalAuthenticate, createChatSession);
router.get('/sessions/:sessionId/messages', optionalAuthenticate, getChatSessionMessages);

// Real-time RAG chat endpoints (streaming SSE & JSON fallback)
router.post('/messages', chatMessageLimiter, optionalAuthenticate, chatMessageValidators, validateRequest, sendChatMessage);
router.post('/stream', chatMessageLimiter, optionalAuthenticate, chatMessageValidators, validateRequest, streamChatMessage);

// Automatic fallback query submission
router.post('/submit-query', querySubmitLimiter, optionalAuthenticate, submitQueryValidators, validateRequest, submitCustomerQuery);

// Admin-only knowledge base synchronization & status (System B)
router.post('/knowledge/sync', authenticate, authorize('ADMIN'), triggerKnowledgeSync);
router.get('/knowledge/status', authenticate, authorize('ADMIN'), getKnowledgeSyncStatus);

// Health & monitoring endpoints
router.get('/health', getChatbotHealth);
router.get('/health/ready', getChatbotReadiness);
router.get('/health/live', getChatbotLiveness);

export default router;
