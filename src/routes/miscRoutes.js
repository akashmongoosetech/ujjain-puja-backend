import { Router } from 'express';
import { getPlatformSettings, updatePlatformSettings } from '../controllers/settingController.js';
import { listEnquiriesAdmin, submitContactEnquiry } from '../controllers/contactController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import { contactValidators } from '../validators/commonValidators.js';

const router = Router();

router.get('/settings', getPlatformSettings);
router.put('/settings', authenticate, authorize('ADMIN'), updatePlatformSettings);

router.post('/contact', contactValidators, validateRequest, submitContactEnquiry);
router.get('/contact', authenticate, authorize('ADMIN'), listEnquiriesAdmin);

export default router;
