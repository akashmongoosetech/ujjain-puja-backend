import { Router } from 'express';
import {
  createBlog,
  deleteBlog,
  getAdminBlogById,
  listAdminBlogs,
  updateBlog,
  updateBlogFeatured,
  updateBlogStatus,
} from '../controllers/blogController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import {
  blogIdParamValidator,
  createOrUpdateBlogValidators,
  updateBlogFeaturedValidators,
  updateBlogStatusValidators,
} from '../validators/blogValidators.js';

const router = Router();

router.use(authenticate, authorize('ADMIN'));

router.get('/', listAdminBlogs);
router.post('/', createOrUpdateBlogValidators, validateRequest, createBlog);
router.get('/:id', blogIdParamValidator, validateRequest, getAdminBlogById);
router.put('/:id', blogIdParamValidator, createOrUpdateBlogValidators, validateRequest, updateBlog);
router.delete('/:id', blogIdParamValidator, validateRequest, deleteBlog);
router.patch('/:id/status', updateBlogStatusValidators, validateRequest, updateBlogStatus);
router.patch('/:id/featured', updateBlogFeaturedValidators, validateRequest, updateBlogFeatured);

export default router;
