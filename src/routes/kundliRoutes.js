import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import {
  createKundliPaymentOrder,
  createKundliRequest,
  getKundliPaymentStatus,
  getMyKundliRequestById,
  getPublicKundliSettings,
  handleKundliPaymentWebhook,
  listMyKundliRequests,
  retryKundliPayment,
} from '../controllers/kundliController.js';
import {
  createKundliRequestValidator,
  kundliIdParamValidator,
  kundliRequestIdParamValidator,
} from '../validators/kundliValidators.js';

const router = Router();

const kundliSubmitLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many Kundli requests submitted. Please wait a few minutes and try again.',
  },
});

const kundliPaymentLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many payment requests. Please wait a moment and try again.',
  },
});

// Public service settings
router.get('/settings', getPublicKundliSettings);

// Cashfree webhook (raw body HMAC verified inside controller — NO JWT middleware)
router.post('/payment/webhook', handleKundliPaymentWebhook);

// Authenticated User Kundli Request routes
router.post(
  '/requests',
  authenticate,
  authorize('USER'),
  kundliSubmitLimiter,
  createKundliRequestValidator,
  validateRequest,
  createKundliRequest
);

router.get('/my-requests', authenticate, authorize('USER'), listMyKundliRequests);

router.get(
  '/my-requests/:id',
  authenticate,
  authorize('USER'),
  kundliIdParamValidator,
  validateRequest,
  getMyKundliRequestById
);

// Payment routes for a specific Kundli Request (ownership enforced in controller)
router.post(
  '/:requestId/create-payment',
  authenticate,
  authorize('USER'),
  kundliPaymentLimiter,
  kundliRequestIdParamValidator,
  validateRequest,
  createKundliPaymentOrder
);

router.post(
  '/:requestId/retry-payment',
  authenticate,
  authorize('USER'),
  kundliPaymentLimiter,
  kundliRequestIdParamValidator,
  validateRequest,
  retryKundliPayment
);

router.get(
  '/:requestId/payment-status',
  authenticate,
  authorize('USER', 'ADMIN'),
  kundliRequestIdParamValidator,
  validateRequest,
  getKundliPaymentStatus
);

export default router;
