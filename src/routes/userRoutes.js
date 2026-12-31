import { Router } from 'express';
import {
  changeMyPassword,
  deleteUserAdmin,
  getMyProfile,
  getUserAdmin,
  listUsersAdmin,
  toggleUserStatusAdmin,
  updateMyProfile,
  updateUserAdmin,
} from '../controllers/userController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { createImageUploader } from '../middleware/upload.js';
import { validateRequest } from '../middleware/validate.js';
import { changePasswordValidators } from '../validators/commonValidators.js';
import { listMyBlogComments } from '../controllers/blogController.js';

const router = Router();
const userAvatarUpload = createImageUploader('users');

// Authenticated devotee self-service
router.get('/me', authenticate, authorize('USER'), getMyProfile);
router.put('/me', authenticate, authorize('USER'), userAvatarUpload.single('avatar'), updateMyProfile);
router.patch('/me/password', authenticate, authorize('USER'), changePasswordValidators, validateRequest, changeMyPassword);
router.get('/my-blog-comments', authenticate, authorize('USER'), listMyBlogComments);

// Admin User Management
router.get('/', authenticate, authorize('ADMIN'), listUsersAdmin);
router.get('/:id', authenticate, authorize('ADMIN'), getUserAdmin);
router.put('/:id', authenticate, authorize('ADMIN'), userAvatarUpload.single('avatar'), updateUserAdmin);
router.patch('/:id/status', authenticate, authorize('ADMIN'), toggleUserStatusAdmin);
router.delete('/:id', authenticate, authorize('ADMIN'), deleteUserAdmin);

export default router;
