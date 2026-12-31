import { asyncHandler } from '../utils/asyncHandler.js';
import {
  deleteSubscriberByAdmin,
  exportSubscribersCsvForAdmin,
  getSubscriberForAdminById,
  listSubscribersForAdmin,
  subscribeNewsletterEmail,
  unsubscribeByToken,
  updateSubscriberStatusByAdmin,
} from '../services/newsletterService.js';

// POST /api/v1/newsletter/subscribe  (alias: /api/newsletter/subscribe)
export const subscribeNewsletter = asyncHandler(async (req, res) => {
  // Strictly pick only email — ignore any extra fields like status or source
  const result = await subscribeNewsletterEmail(req.body?.email);
  return res.status(201).json({
    success: true,
    message: result.message,
  });
});

// GET /api/v1/newsletter/unsubscribe/:token
export const unsubscribeViaGet = asyncHandler(async (req, res) => {
  const result = await unsubscribeByToken(req.params.token);
  return res.status(200).json({
    success: true,
    message: result.message,
    data: { status: result.status },
  });
});

// POST /api/v1/newsletter/unsubscribe
export const unsubscribeViaPost = asyncHandler(async (req, res) => {
  const result = await unsubscribeByToken(req.body?.token);
  return res.status(200).json({
    success: true,
    message: result.message,
    data: { status: result.status },
  });
});

// GET /api/v1/admin/newsletter/subscribers
export const listAdminSubscribers = asyncHandler(async (req, res) => {
  const result = await listSubscribersForAdmin({
    search: req.query.search,
    status: req.query.status,
    page: req.query.page,
    limit: req.query.limit,
  });
  return res.status(200).json({
    success: true,
    ...result,
  });
});

// GET /api/v1/admin/newsletter/subscribers/export
export const exportAdminSubscribersCsv = asyncHandler(async (req, res) => {
  const csv = await exportSubscribersCsvForAdmin({
    search: req.query.search,
    status: req.query.status,
  });
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="newsletter-subscribers-${stamp}.csv"`);
  return res.status(200).send(csv);
});

// GET /api/v1/admin/newsletter/subscribers/:id
export const getAdminSubscriber = asyncHandler(async (req, res) => {
  const subscriber = await getSubscriberForAdminById(req.params.id);
  return res.status(200).json({
    success: true,
    data: subscriber,
  });
});

// PATCH /api/v1/admin/newsletter/subscribers/:id/status
export const updateAdminSubscriberStatus = asyncHandler(async (req, res) => {
  const subscriber = await updateSubscriberStatusByAdmin(req.params.id, req.body.status);
  return res.status(200).json({
    success: true,
    message:
      subscriber.status === 'ACTIVE'
        ? 'Subscriber reactivated successfully.'
        : 'Subscriber marked as unsubscribed.',
    data: subscriber,
  });
});

// DELETE /api/v1/admin/newsletter/subscribers/:id
export const deleteAdminSubscriber = asyncHandler(async (req, res) => {
  const result = await deleteSubscriberByAdmin(req.params.id);
  return res.status(200).json({
    success: true,
    message: 'Subscriber record deleted.',
    data: result,
  });
});
