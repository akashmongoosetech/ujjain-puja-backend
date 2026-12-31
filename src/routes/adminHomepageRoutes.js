import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import {
  getAdminHomepage,
  resetAdminHomepage,
  updateAdminHomepage,
} from '../controllers/homepageController.js';
import { updateHomepageSettingsValidator } from '../validators/homepageValidators.js';

const router = Router();

router.use(authenticate, authorize('ADMIN'));

router.get('/', getAdminHomepage);
router.put('/', updateHomepageSettingsValidator, validateRequest, updateAdminHomepage);
router.post('/reset', resetAdminHomepage);

export default router;
