import { Router } from 'express';
import {
  getUnreadNotificationCount,
  listMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../controllers/notificationController.js';
import { authenticate, authorize } from '../middleware/auth.js';

const router = Router();

router.get('/', authenticate, authorize('USER', 'ADMIN'), listMyNotifications);
router.get('/unread-count', authenticate, authorize('USER', 'ADMIN'), getUnreadNotificationCount);
router.patch('/read-all', authenticate, authorize('USER', 'ADMIN'), markAllNotificationsRead);
router.patch('/:id/read', authenticate, authorize('USER', 'ADMIN'), markNotificationRead);

export default router;
