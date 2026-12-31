import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import {
  getAdminKundliRequestById,
  getAdminKundliSettings,
  listAdminKundliRequests,
  updateAdminKundliSettings,
  updateKundliDelivery,
  updateKundliNotes,
  updateKundliStatus,
} from '../controllers/kundliController.js';
import {
  adminListKundliQueryValidator,
  kundliIdParamValidator,
  updateKundliDeliveryValidator,
  updateKundliNotesValidator,
  updateKundliSettingsValidator,
  updateKundliStatusValidator,
} from '../validators/kundliValidators.js';

const router = Router();

router.use(authenticate, authorize('ADMIN'));

// Keep static /settings routes before /requests/:id
router.get('/settings', getAdminKundliSettings);
router.put('/settings', updateKundliSettingsValidator, validateRequest, updateAdminKundliSettings);

router.get('/requests', adminListKundliQueryValidator, validateRequest, listAdminKundliRequests);
router.get('/requests/:id', kundliIdParamValidator, validateRequest, getAdminKundliRequestById);

router.patch(
  '/requests/:id/status',
  kundliIdParamValidator,
  updateKundliStatusValidator,
  validateRequest,
  updateKundliStatus
);

router.patch(
  '/requests/:id/notes',
  kundliIdParamValidator,
  updateKundliNotesValidator,
  validateRequest,
  updateKundliNotes
);

router.patch(
  '/requests/:id/delivery',
  kundliIdParamValidator,
  updateKundliDeliveryValidator,
  validateRequest,
  updateKundliDelivery
);

export default router;
