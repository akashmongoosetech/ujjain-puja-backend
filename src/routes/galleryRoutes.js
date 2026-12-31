import { Router } from 'express';
import {
  getPublicGalleryItemById,
  listPublicGallery,
  listPublicGalleryCategories,
  listPublicGalleryFeatured,
} from '../controllers/galleryController.js';

const router = Router();

// Strictly active items and active categories only
router.get('/categories', listPublicGalleryCategories);
router.get('/featured', listPublicGalleryFeatured);
router.get('/', listPublicGallery);
router.get('/:id', getPublicGalleryItemById);

export default router;
