import { asyncHandler } from '../utils/asyncHandler.js';
import {
  createAdminTestimonial,
  deleteAdminTestimonial,
  getAdminHomepageSettings,
  getPublicHomepagePayload,
  listAdminTestimonials,
  listApprovedTestimonials,
  resetAdminHomepageSettings,
  submitPublicTestimonial,
  updateAdminHomepageSettings,
  updateAdminTestimonial,
} from '../services/homepageService.js';
import { emitContentChange } from '../services/seoAutomationService.js';

// GET /api/v1/homepage (alias: /api/homepage)
export const getPublicHomepage = asyncHandler(async (_req, res) => {
  const payload = await getPublicHomepagePayload();
  return res.status(200).json({
    success: true,
    data: payload,
  });
});

// GET /api/v1/admin/homepage (alias: /api/admin/homepage)
export const getAdminHomepage = asyncHandler(async (_req, res) => {
  const result = await getAdminHomepageSettings();
  return res.status(200).json({
    success: true,
    data: result.settings,
    availableFeaturedOptions: result.availableFeaturedOptions,
  });
});

// PUT /api/v1/admin/homepage
export const updateAdminHomepage = asyncHandler(async (req, res) => {
  const updated = await updateAdminHomepageSettings(req.body || {}, req.user?.id || req.user?._id);
  emitContentChange({
    entityType: 'HOMEPAGE',
    entityId: 'default',
    eventType: 'UPDATED',
    affectedPath: '/',
    summary: 'Homepage settings updated.',
    adminId: req.user?.id || req.user?._id || null,
  });
  return res.status(200).json({
    success: true,
    message: 'Homepage settings saved successfully.',
    data: updated,
  });
});

// POST /api/v1/admin/homepage/reset
export const resetAdminHomepage = asyncHandler(async (req, res) => {
  const updated = await resetAdminHomepageSettings(req.user?.id || req.user?._id);
  emitContentChange({
    entityType: 'HOMEPAGE',
    entityId: 'default',
    eventType: 'UPDATED',
    affectedPath: '/',
    summary: 'Homepage settings reset to defaults.',
    adminId: req.user?.id || req.user?._id || null,
  });
  return res.status(200).json({
    success: true,
    message: 'Homepage settings reset to defaults.',
    data: updated,
  });
});

// GET /api/v1/testimonials (alias: /api/testimonials) — APPROVED only
export const getApprovedTestimonials = asyncHandler(async (req, res) => {
  const result = await listApprovedTestimonials({
    page: req.query.page,
    limit: req.query.limit,
  });
  return res.status(200).json({
    success: true,
    ...result,
  });
});

// POST /api/v1/testimonials — public submission saved as PENDING for moderation
export const submitTestimonial = asyncHandler(async (req, res) => {
  const result = await submitPublicTestimonial(
    {
      name: req.body.name,
      city: req.body.city,
      state: req.body.state,
      serviceUsed: req.body.serviceUsed,
      rating: req.body.rating,
      content: req.body.content,
      email: req.body.email,
      profileImageUrl: req.body.profileImageUrl,
    },
    req.user?.id || null
  );
  return res.status(201).json({
    success: true,
    message: result.message,
    data: { id: result.id, status: result.status },
  });
});

// GET /api/v1/admin/testimonials
export const getAdminTestimonials = asyncHandler(async (req, res) => {
  const result = await listAdminTestimonials({
    status: req.query.status,
    search: req.query.search,
    page: req.query.page,
    limit: req.query.limit,
  });
  return res.status(200).json({
    success: true,
    ...result,
  });
});

// POST /api/v1/admin/testimonials
export const postAdminTestimonial = asyncHandler(async (req, res) => {
  const created = await createAdminTestimonial(req.body || {}, req.user?.id || req.user?._id);
  emitContentChange({
    entityType: 'TESTIMONIAL',
    entityId: String(created?.id || created?._id || ''),
    eventType: 'CREATED',
    affectedPath: '/testimonials',
    summary: 'Admin testimonial added.',
    adminId: req.user?.id || req.user?._id || null,
  });
  return res.status(201).json({
    success: true,
    message: 'Testimonial added successfully.',
    data: created,
  });
});

// PATCH /api/v1/admin/testimonials/:id
export const patchAdminTestimonial = asyncHandler(async (req, res) => {
  const updated = await updateAdminTestimonial(
    req.params.id,
    req.body || {},
    req.user?.id || req.user?._id
  );
  emitContentChange({
    entityType: 'TESTIMONIAL',
    entityId: String(req.params.id || ''),
    eventType: updated?.status === 'APPROVED' ? 'PUBLISHED' : 'UPDATED',
    affectedPath: '/testimonials',
    summary: `Testimonial updated (${updated?.status || 'updated'}).`,
    adminId: req.user?.id || req.user?._id || null,
  });
  return res.status(200).json({
    success: true,
    message: 'Testimonial updated successfully.',
    data: updated,
  });
});

// DELETE /api/v1/admin/testimonials/:id
export const removeAdminTestimonial = asyncHandler(async (req, res) => {
  const result = await deleteAdminTestimonial(req.params.id);
  emitContentChange({
    entityType: 'TESTIMONIAL',
    entityId: String(req.params.id || ''),
    eventType: 'DELETED',
    affectedPath: '/testimonials',
    summary: 'Testimonial deleted.',
    adminId: req.user?.id || req.user?._id || null,
  });
  return res.status(200).json({
    success: true,
    message: 'Testimonial deleted successfully.',
    data: result,
  });
});
