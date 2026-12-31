import { Router } from 'express';
import {
  listPaymentsAdmin,
  markCashPaymentReceived,
} from '../controllers/paymentController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import { markCashReceivedValidators } from '../validators/paymentValidators.js';

const router = Router();

router.use(authenticate, authorize('ADMIN'));

router.get('/', listPaymentsAdmin);
router.post(
  '/:paymentId/mark-cash-received',
  markCashReceivedValidators,
  validateRequest,
  markCashPaymentReceived
);

export default router;
