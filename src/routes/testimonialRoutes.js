import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { validateRequest } from '../middleware/validate.js';
import {
  getApprovedTestimonials,
  submitTestimonial,
} from '../controllers/homepageController.js';
import {
  publicTestimonialListValidator,
  submitTestimonialValidator,
} from '../validators/homepageValidators.js';

const router = Router();

const submitLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    code: 'RATE_LIMITED',
    message: 'Too many feedback submissions. Please try again later.',
  },
});

router.get('/', publicTestimonialListValidator, validateRequest, getApprovedTestimonials);
router.post('/', submitLimiter, submitTestimonialValidator, validateRequest, submitTestimonial);

export default router;
