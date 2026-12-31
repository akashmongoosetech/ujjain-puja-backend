import { Router } from 'express';
import {
  createGalleryCategory,
  createGalleryItem,
  deleteGalleryCategory,
  deleteGalleryItem,
  getAdminGalleryById,
  getAdminGalleryCategoryById,
  listAdminGallery,
  listAdminGalleryCategories,
  updateGalleryCategory,
  updateGalleryCategoryStatus,
  updateGalleryItem,
  updateGalleryItemFeatured,
  updateGalleryItemOrder,
  updateGalleryItemStatus,
} from '../controllers/galleryController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import {
  categoryValidators,
  featuredToggleValidators,
  galleryIdParamValidator,
  galleryItemValidators,
  orderUpdateValidators,
  statusToggleValidators,
} from '../validators/galleryValidators.js';

const router = Router();

router.use(authenticate, authorize('ADMIN'));

// Category routes MUST be declared before /:id
router.get('/categories', listAdminGalleryCategories);
router.post('/categories', categoryValidators, validateRequest, createGalleryCategory);
router.get('/categories/:id', galleryIdParamValidator, validateRequest, getAdminGalleryCategoryById);
router.put('/categories/:id', galleryIdParamValidator, categoryValidators, validateRequest, updateGalleryCategory);
router.patch('/categories/:id/status', statusToggleValidators, validateRequest, updateGalleryCategoryStatus);
router.delete('/categories/:id', galleryIdParamValidator, validateRequest, deleteGalleryCategory);

// Gallery item routes
router.get('/', listAdminGallery);
router.post('/', galleryItemValidators, validateRequest, createGalleryItem);
router.get('/:id', galleryIdParamValidator, validateRequest, getAdminGalleryById);
router.put('/:id', galleryIdParamValidator, galleryItemValidators, validateRequest, updateGalleryItem);
router.patch('/:id/status', statusToggleValidators, validateRequest, updateGalleryItemStatus);
router.patch('/:id/featured', featuredToggleValidators, validateRequest, updateGalleryItemFeatured);
router.patch('/:id/order', orderUpdateValidators, validateRequest, updateGalleryItemOrder);
router.delete('/:id', galleryIdParamValidator, validateRequest, deleteGalleryItem);

export default router;
