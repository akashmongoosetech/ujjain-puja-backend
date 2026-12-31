import { Router } from 'express';
import {
  deleteCustomerQueryAdmin,
  getAdminChatbotSettings,
  listCustomerQueriesAdmin,
  updateAdminChatbotSettings,
  updateCustomerQueryAdmin,
} from '../controllers/adminChatController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import { updateChatbotSettingsValidators, updateQueryValidators } from '../validators/chatValidators.js';

const router = Router();

// Every admin chat route requires strict ADMIN authentication and authorization
router.use(authenticate, authorize('ADMIN'));

router.get('/queries', listCustomerQueriesAdmin);
router.patch('/queries/:id', updateQueryValidators, validateRequest, updateCustomerQueryAdmin);
router.delete('/queries/:id', deleteCustomerQueryAdmin);

router.get('/settings', getAdminChatbotSettings);
router.put('/settings', updateChatbotSettingsValidators, validateRequest, updateAdminChatbotSettings);

export default router;
