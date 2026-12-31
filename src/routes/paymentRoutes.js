import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  createPaymentOrder,
  getPaymentById,
  getPaymentConfig,
  getPaymentsForBooking,
  handlePaymentWebhook,
  listPaymentsAdmin,
  markCashPaymentReceived,
  retryPayment,
  verifyPaymentByOrderId,
} from '../controllers/paymentController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import {
  createOrderValidators,
  markCashReceivedValidators,
  orderIdParamValidators,
  paymentIdParamValidators,
} from '../validators/paymentValidators.js';

const router = Router();

const paymentMutationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many payment attempts. Please try again shortly.' },
});

const webhookLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
});

// Public non-secret config (environment & whether gateway is configured)
router.get('/config', getPaymentConfig);

// Cashfree webhook (raw body HMAC-SHA256 verified in controller)
router.post('/webhook', webhookLimiter, handlePaymentWebhook);

// Admin routes (kept before /:paymentId param route)
router.get('/admin/all', authenticate, authorize('ADMIN'), listPaymentsAdmin);
router.post(
  '/admin/:paymentId/mark-cash-received',
  authenticate,
  authorize('ADMIN'),
  markCashReceivedValidators,
  validateRequest,
  markCashPaymentReceived
);

// User order creation, retry, and server-side verification
router.post(
  '/create-order',
  authenticate,
  authorize('USER'),
  paymentMutationLimiter,
  createOrderValidators,
  validateRequest,
  createPaymentOrder
);
router.post(
  '/orders',
  authenticate,
  authorize('USER'),
  paymentMutationLimiter,
  createOrderValidators,
  validateRequest,
  createPaymentOrder
);
router.get(
  '/verify/:orderId',
  authenticate,
  authorize('USER', 'ADMIN'),
  orderIdParamValidators,
  validateRequest,
  verifyPaymentByOrderId
);
router.post(
  '/verify',
  authenticate,
  authorize('USER', 'ADMIN'),
  verifyPaymentByOrderId
);
router.get(
  '/booking/:bookingId',
  authenticate,
  authorize('USER', 'ADMIN'),
  getPaymentsForBooking
);
router.post(
  '/:paymentId/retry',
  authenticate,
  authorize('USER'),
  paymentMutationLimiter,
  paymentIdParamValidators,
  validateRequest,
  retryPayment
);
router.get(
  '/:paymentId',
  authenticate,
  authorize('USER', 'ADMIN'),
  paymentIdParamValidators,
  validateRequest,
  getPaymentById
);

export default router;
