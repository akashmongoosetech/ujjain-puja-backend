import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { validateRequest } from '../middleware/validate.js';
import {
  subscribeNewsletter,
  unsubscribeViaGet,
  unsubscribeViaPost,
} from '../controllers/newsletterController.js';
import {
  subscribeNewsletterValidator,
  unsubscribeBodyValidator,
  unsubscribeTokenValidator,
} from '../validators/newsletterValidators.js';

const router = Router();

const subscribeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    code: 'RATE_LIMITED',
    message: 'Too many subscription attempts. Please wait a few minutes and try again.',
  },
});

const unsubscribeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    code: 'RATE_LIMITED',
    message: 'Too many requests. Please try again later.',
  },
});

// Public — no authentication required
router.post('/subscribe', subscribeLimiter, subscribeNewsletterValidator, validateRequest, subscribeNewsletter);
router.get(
  '/unsubscribe/:token',
  unsubscribeLimiter,
  unsubscribeTokenValidator,
  validateRequest,
  unsubscribeViaGet
);
router.post(
  '/unsubscribe',
  unsubscribeLimiter,
  unsubscribeBodyValidator,
  validateRequest,
  unsubscribeViaPost
);

export default router;
