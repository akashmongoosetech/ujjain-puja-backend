import { Router } from 'express';
import {
  approveComment,
  deleteComment,
  getCommentByIdAdmin,
  listCommentsAdmin,
  rejectComment,
} from '../controllers/blogCommentController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import { blogCommentIdParamValidator } from '../validators/blogValidators.js';

const router = Router();

router.use(authenticate, authorize('ADMIN'));

router.get('/', listCommentsAdmin);
router.get('/:id', blogCommentIdParamValidator, validateRequest, getCommentByIdAdmin);
router.patch('/:id/approve', blogCommentIdParamValidator, validateRequest, approveComment);
router.patch('/:id/reject', blogCommentIdParamValidator, validateRequest, rejectComment);
router.delete('/:id', blogCommentIdParamValidator, validateRequest, deleteComment);

export default router;
