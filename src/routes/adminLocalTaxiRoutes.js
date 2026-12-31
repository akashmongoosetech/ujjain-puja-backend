import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import {
  deleteLocalTaxiBooking,
  getAdminLocalTaxiBookingById,
  listAdminLocalTaxiBookings,
  updateLocalTaxiBookingNotes,
  updateLocalTaxiBookingStatus,
} from '../controllers/localTaxiController.js';
import {
  adminListTaxiQueryValidator,
  travelIdParamValidator,
  updateTravelNotesValidator,
  updateTravelStatusValidator,
} from '../validators/travelValidators.js';

const router = Router();

router.use(authenticate, authorize('ADMIN'));

router.get('/', adminListTaxiQueryValidator, validateRequest, listAdminLocalTaxiBookings);
router.get('/:id', travelIdParamValidator, validateRequest, getAdminLocalTaxiBookingById);
router.patch(
  '/:id/status',
  travelIdParamValidator,
  updateTravelStatusValidator,
  validateRequest,
  updateLocalTaxiBookingStatus
);
router.patch(
  '/:id/notes',
  travelIdParamValidator,
  updateTravelNotesValidator,
  validateRequest,
  updateLocalTaxiBookingNotes
);
router.delete('/:id', travelIdParamValidator, validateRequest, deleteLocalTaxiBooking);

export default router;
