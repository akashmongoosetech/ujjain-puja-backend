import { Router } from 'express';
import {
  createPuja,
  deletePuja,
  getPujaById,
  getPujaBySlug,
  listPujas,
  updatePuja,
} from '../controllers/pujaController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { createImageUploader } from '../middleware/upload.js';
import { validateRequest } from '../middleware/validate.js';
import { pujaUpdateValidators, pujaValidators } from '../validators/commonValidators.js';

const router = Router();
const pujaImageUpload = createImageUploader('pujas');

router.get('/', listPujas);
router.get('/slug/:slug', getPujaBySlug);
router.get('/:id', getPujaById);
router.post('/', authenticate, authorize('ADMIN'), pujaImageUpload.single('image'), pujaValidators, validateRequest, createPuja);
router.put('/:id', authenticate, authorize('ADMIN'), pujaImageUpload.single('image'), pujaUpdateValidators, validateRequest, updatePuja);
router.delete('/:id', authenticate, authorize('ADMIN'), deletePuja);

export default router;
