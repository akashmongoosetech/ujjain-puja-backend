import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  createDonation,
  downloadReceipt,
  getDonationCategoryBySlug,
  getDonationConfig,
  getDonationStatus,
  handleDonationWebhook,
  listDonationCategories,
  retryDonation,
  revokeReceiptToken,
  verifyDonationPayment,
} from '../controllers/donationController.js';
import {
  donationCreateValidators,
  donationReferenceParamValidators,
  donationRetryValidators,
  receiptTokenParamValidators,
} from '../validators/donationValidators.js';
import { validateRequest } from '../middleware/validate.js';
import { authenticate, authorize } from '../middleware/auth.js';

const router = Router();

const publicMutationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many donation attempts. Please try again shortly.' },
});

const verificationLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
});

// Public configuration + category routes
router.get('/config', getDonationConfig);
router.get('/categories', listDonationCategories);
router.get('/categories/:slug', getDonationCategoryBySlug);

// Public donation routes
router.post('/create', publicMutationLimiter, donationCreateValidators, validateRequest, createDonation);
router.post(
  '/:reference/retry',
  publicMutationLimiter,
  donationReferenceParamValidators,
  donationRetryValidators,
  validateRequest,
  retryDonation
);
router.get('/:reference/status', donationReferenceParamValidators, validateRequest, getDonationStatus);
router.post(
  '/:reference/verify-payment',
  verificationLimiter,
  donationReferenceParamValidators,
  validateRequest,
  verifyDonationPayment
);

// Receipt routes: download by secret token; revocation is admin-only.
router.get('/receipt/:token', receiptTokenParamValidators, validateRequest, downloadReceipt);
router.post(
  '/receipt/:reference/revoke',
  authenticate,
  authorize('ADMIN'),
  donationReferenceParamValidators,
  validateRequest,
  revokeReceiptToken
);

// Cashfree webhook (raw body captured in app.js verify middleware)
router.post('/webhook/cashfree', handleDonationWebhook);

export default router;
