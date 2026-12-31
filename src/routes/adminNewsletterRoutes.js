import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import {
  deleteAdminSubscriber,
  exportAdminSubscribersCsv,
  getAdminSubscriber,
  listAdminSubscribers,
  updateAdminSubscriberStatus,
} from '../controllers/newsletterController.js';
import {
  adminNewsletterListValidator,
  adminUpdateSubscriberStatusValidator,
  subscriberIdParamValidator,
} from '../validators/newsletterValidators.js';

const router = Router();

// Strictly ADMIN-only — never expose subscriber emails publicly
router.use(authenticate, authorize('ADMIN'));

router.get(
  '/subscribers',
  adminNewsletterListValidator,
  validateRequest,
  listAdminSubscribers
);
router.get(
  '/subscribers/export',
  adminNewsletterListValidator,
  validateRequest,
  exportAdminSubscribersCsv
);
router.get(
  '/subscribers/:id',
  subscriberIdParamValidator,
  validateRequest,
  getAdminSubscriber
);
router.patch(
  '/subscribers/:id/status',
  subscriberIdParamValidator,
  adminUpdateSubscriberStatusValidator,
  validateRequest,
  updateAdminSubscriberStatus
);
router.delete(
  '/subscribers/:id',
  subscriberIdParamValidator,
  validateRequest,
  deleteAdminSubscriber
);

export default router;
