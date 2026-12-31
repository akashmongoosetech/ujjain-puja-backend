import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  createBlogComment,
  getPublishedBlogBySlug,
  listApprovedCommentsBySlug,
  listFeaturedBlogs,
  listPublishedBlogs,
} from '../controllers/blogController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import { createBlogCommentValidators } from '../validators/blogValidators.js';

const router = Router();

const commentSubmitLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    code: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many comments submitted. Please wait a few minutes before trying again.',
  },
});

// Public blog routes (strictly PUBLISHED content only)
router.get('/', listPublishedBlogs);
router.get('/featured', listFeaturedBlogs);
router.get('/:slug/comments', listApprovedCommentsBySlug);
router.get('/:slug', getPublishedBlogBySlug);

// Authenticated user comment submission (rate-limited, forced PENDING)
router.post(
  '/:blogId/comments',
  authenticate,
  authorize('USER'),
  commentSubmitLimiter,
  createBlogCommentValidators,
  validateRequest,
  createBlogComment
);

export default router;
