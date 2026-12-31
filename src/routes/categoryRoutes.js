import { Router } from 'express';
import {
  createCategory,
  deleteCategory,
  getCategoryBySlug,
  listCategories,
  updateCategory,
} from '../controllers/categoryController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { createImageUploader } from '../middleware/upload.js';
import { validateRequest } from '../middleware/validate.js';
import { categoryUpdateValidators, categoryValidators } from '../validators/commonValidators.js';

const router = Router();
const categoryImageUpload = createImageUploader('categories');

router.get('/', listCategories);
router.get('/:slug', getCategoryBySlug);
router.post('/', authenticate, authorize('ADMIN'), categoryImageUpload.single('image'), categoryValidators, validateRequest, createCategory);
router.put('/:id', authenticate, authorize('ADMIN'), categoryImageUpload.single('image'), categoryUpdateValidators, validateRequest, updateCategory);
router.delete('/:id', authenticate, authorize('ADMIN'), deleteCategory);

export default router;
