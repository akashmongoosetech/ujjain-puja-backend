import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import {
  createLocalTaxiBooking,
  getMyLocalTaxiBookingById,
  listMyLocalTaxiBookings,
} from '../controllers/localTaxiController.js';
import {
  createLocalTaxiValidator,
  travelIdParamValidator,
} from '../validators/travelValidators.js';

const router = Router();

const taxiSubmitLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many taxi booking requests submitted. Please wait a few minutes and try again.',
  },
});

router.use(authenticate, authorize('USER'));

router.post(
  '/',
  taxiSubmitLimiter,
  createLocalTaxiValidator,
  validateRequest,
  createLocalTaxiBooking
);
router.get('/my-bookings', listMyLocalTaxiBookings);
router.get('/:id', travelIdParamValidator, validateRequest, getMyLocalTaxiBookingById);

export default router;
