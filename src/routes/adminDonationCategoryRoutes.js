import { Router } from 'express';
import {
  createDonationCategory,
  deleteDonationCategory,
  getDonationCategoryAdmin,
  listDonationCategoriesAdmin,
  updateDonationCategory,
  updateDonationCategoryStatus,
} from '../controllers/donationCategoryController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import {
  categoryIdParamValidators,
  categoryStatusValidators,
  categoryValidators,
  categoryUpdateValidators,
} from '../validators/donationValidators.js';

const router = Router();

router.use(authenticate, authorize('ADMIN'));

router.get('/', listDonationCategoriesAdmin);
router.post('/', categoryValidators, validateRequest, createDonationCategory);
router.get('/:id', categoryIdParamValidators, validateRequest, getDonationCategoryAdmin);
router.put('/:id', categoryIdParamValidators, categoryUpdateValidators, validateRequest, updateDonationCategory);
router.patch('/:id/status', categoryIdParamValidators, categoryStatusValidators, validateRequest, updateDonationCategoryStatus);
router.delete('/:id', categoryIdParamValidators, validateRequest, deleteDonationCategory);

export default router;
