import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import {
  getAdminTestimonials,
  patchAdminTestimonial,
  postAdminTestimonial,
  removeAdminTestimonial,
} from '../controllers/homepageController.js';
import {
  adminCreateTestimonialValidator,
  adminTestimonialListValidator,
  adminUpdateTestimonialValidator,
  testimonialIdParamValidator,
} from '../validators/homepageValidators.js';

const router = Router();

router.use(authenticate, authorize('ADMIN'));

router.get('/', adminTestimonialListValidator, validateRequest, getAdminTestimonials);
router.post('/', adminCreateTestimonialValidator, validateRequest, postAdminTestimonial);
router.patch(
  '/:id',
  testimonialIdParamValidator,
  adminUpdateTestimonialValidator,
  validateRequest,
  patchAdminTestimonial
);
router.delete('/:id', testimonialIdParamValidator, validateRequest, removeAdminTestimonial);

export default router;
