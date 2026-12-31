import { Router } from 'express';
import {
  cancelMyBooking,
  createBooking,
  getBookingDetails,
  getMyBookings,
  listAllBookingsAdmin,
  updateBookingAdmin,
} from '../controllers/bookingController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import { bookingCreateValidators } from '../validators/commonValidators.js';

const router = Router();

router.post('/', authenticate, authorize('USER'), bookingCreateValidators, validateRequest, createBooking);
router.get('/my', authenticate, authorize('USER'), getMyBookings);
router.patch('/:id/cancel', authenticate, authorize('USER'), cancelMyBooking);

router.get('/admin/all', authenticate, authorize('ADMIN'), listAllBookingsAdmin);
router.patch('/admin/:id', authenticate, authorize('ADMIN'), updateBookingAdmin);

router.get('/:id', authenticate, authorize('USER', 'ADMIN'), getBookingDetails);

export default router;
