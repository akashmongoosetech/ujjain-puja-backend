import { Router } from 'express';
import {
  downloadDonationReceiptAdmin,
  exportDonationsAdmin,
  getDonationDetailAdmin,
  getDonationStatsAdmin,
  listDonationsAdmin,
} from '../controllers/donationController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import { adminDonationQueryValidators } from '../validators/donationValidators.js';

const router = Router();

router.use(authenticate, authorize('ADMIN'));

// Static segments must be registered before /:id so they are not captured as an id.
router.get('/', adminDonationQueryValidators, validateRequest, listDonationsAdmin);
router.get('/stats', getDonationStatsAdmin);
router.get('/export', exportDonationsAdmin);
router.get('/:id/receipt', downloadDonationReceiptAdmin);
router.get('/:id', getDonationDetailAdmin);

export default router;
