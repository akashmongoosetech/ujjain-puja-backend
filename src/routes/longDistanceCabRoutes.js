import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import {
  createLongDistanceCabBooking,
  getMyCabBookingById,
  listMyCabBookings,
} from '../controllers/longDistanceCabController.js';
import {
  createLongDistanceCabValidator,
  travelIdParamValidator,
} from '../validators/travelValidators.js';

const router = Router();

const cabSubmitLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many cab booking requests submitted. Please wait a few minutes and try again.',
  },
});

router.use(authenticate, authorize('USER'));

router.post(
  '/',
  cabSubmitLimiter,
  createLongDistanceCabValidator,
  validateRequest,
  createLongDistanceCabBooking
);
router.get('/my-bookings', listMyCabBookings);
router.get('/:id', travelIdParamValidator, validateRequest, getMyCabBookingById);

export default router;
