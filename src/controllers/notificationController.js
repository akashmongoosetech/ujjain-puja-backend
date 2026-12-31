import { Notification } from '../models/Notification.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getUnreadCount, listNotifications, markRead, markAllRead } from '../services/notificationService.js';

export const listMyNotifications = asyncHandler(async (req, res) => {
  const recipientId = req.auth.role === 'ADMIN' ? 'ALL_ADMINS' : req.auth.id;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const result = await listNotifications(req.auth.role, recipientId, page, limit);
  res.json({ success: true, data: result.notifications, meta: { page, limit, total: result.total, totalPages: result.totalPages } });
});

export const getUnreadNotificationCount = asyncHandler(async (req, res) => {
  const recipientId = req.auth.role === 'ADMIN' ? 'ALL_ADMINS' : req.auth.id;
  const count = await getUnreadCount(req.auth.role, recipientId);
  res.json({ success: true, data: { count } });
});

export const markNotificationRead = asyncHandler(async (req, res) => {
  const recipientId = req.auth.role === 'ADMIN' ? 'ALL_ADMINS' : req.auth.id;
  const notification = await markRead(req.params.id, req.auth.role, recipientId);
  res.json({ success: true, data: notification });
});

export const markAllNotificationsRead = asyncHandler(async (req, res) => {
  const recipientId = req.auth.role === 'ADMIN' ? 'ALL_ADMINS' : req.auth.id;
  await markAllRead(req.auth.role, recipientId);
  res.json({ success: true });
});
