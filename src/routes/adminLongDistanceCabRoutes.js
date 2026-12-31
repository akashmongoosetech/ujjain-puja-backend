import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import {
  deleteCabBooking,
  getAdminCabBookingById,
  listAdminCabBookings,
  updateCabBookingNotes,
  updateCabBookingStatus,
} from '../controllers/longDistanceCabController.js';
import {
  adminListCabQueryValidator,
  travelIdParamValidator,
  updateTravelNotesValidator,
  updateTravelStatusValidator,
} from '../validators/travelValidators.js';

const router = Router();

router.use(authenticate, authorize('ADMIN'));

router.get('/', adminListCabQueryValidator, validateRequest, listAdminCabBookings);
router.get('/:id', travelIdParamValidator, validateRequest, getAdminCabBookingById);
router.patch(
  '/:id/status',
  travelIdParamValidator,
  updateTravelStatusValidator,
  validateRequest,
  updateCabBookingStatus
);
router.patch(
  '/:id/notes',
  travelIdParamValidator,
  updateTravelNotesValidator,
  validateRequest,
  updateCabBookingNotes
);
router.delete('/:id', travelIdParamValidator, validateRequest, deleteCabBooking);

export default router;
