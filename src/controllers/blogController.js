import mongoose from 'mongoose';
import { Blog } from '../models/Blog.js';
import { BlogComment } from '../models/BlogComment.js';
import { env } from '../config/env.js';
import { badRequest, conflict, notFound } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sanitizePlainText } from '../utils/htmlSanitizer.js';
import {
  formatPublicBlog,
  formatPublicComment,
  resolvePublishedAt,
  sanitizeBlogPayload,
} from '../services/blogService.js';
import { recordSlugRedirect } from '../services/seoService.js';
import { emitContentChange } from '../services/seoAutomationService.js';

function getSiteBaseUrl() {
  const firstOrigin = env.allowedOrigins[0] || env.frontendUrl || '';
  return String(firstOrigin).replace(/\/$/, '');
}

function escapeRegex(value = '') {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parsePagination(query, defaultLimit = 12, maxLimit = 50) {
  const page = Math.max(1, Number.parseInt(String(query.page || '1'), 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, Number.parseInt(String(query.limit || String(defaultLimit)), 10) || defaultLimit));
  return { page, limit, skip: (page - 1) * limit };
}

// ---------------------------------------------------------------------------
// PUBLIC BLOG APIS
// ---------------------------------------------------------------------------

export const listPublishedBlogs = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, 9, 50);
  const filter = { status: 'PUBLISHED' };

  const search = String(req.query.search || '').trim();
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ title: regex }, { excerpt: regex }, { tags: regex }, { content: regex }];
  }

  const tag = String(req.query.tag || '').trim();
  if (tag && tag.toLowerCase() !== 'all') {
    filter.tags = new RegExp(`^${escapeRegex(tag)}$`, 'i');
  }

  const category = String(req.query.category || '').trim();
  if (category && category.toLowerCase() !== 'all') {
    filter.category = new RegExp(`^${escapeRegex(category)}$`, 'i');
  }

  if (req.query.featured === 'true') {
    filter.isFeatured = true;
  }

  const [blogs, total, distinctTags] = await Promise.all([
    Blog.find(filter)
      .sort({ isFeatured: -1, publishedAt: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Blog.countDocuments(filter),
    Blog.distinct('tags', { status: 'PUBLISHED' }),
  ]);

  const siteBaseUrl = getSiteBaseUrl();
  res.json({
    success: true,
    data: blogs.map((b) => formatPublicBlog(b, siteBaseUrl)),
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      availableTags: distinctTags.filter(Boolean).sort((a, b) => a.localeCompare(b)),
    },
  });
});

export const listFeaturedBlogs = asyncHandler(async (req, res) => {
  const limit = Math.min(10, Math.max(1, Number.parseInt(String(req.query.limit || '3'), 10) || 3));
  const blogs = await Blog.find({ status: 'PUBLISHED', isFeatured: true })
    .sort({ publishedAt: -1, createdAt: -1 })
    .limit(limit);

  const siteBaseUrl = getSiteBaseUrl();
  res.json({
    success: true,
    data: blogs.map((b) => formatPublicBlog(b, siteBaseUrl)),
  });
});

export const getPublishedBlogBySlug = asyncHandler(async (req, res) => {
  const slug = String(req.params.slug || '').trim().toLowerCase();
  if (!slug) {
    throw notFound('Blog article not found.');
  }

  const blog = await Blog.findOne({ slug, status: 'PUBLISHED' });
  if (!blog) {
    throw notFound('Blog article not found.');
  }

  const siteBaseUrl = getSiteBaseUrl();
  res.json({
    success: true,
    data: formatPublicBlog(blog, siteBaseUrl),
  });
});

export const listApprovedCommentsBySlug = asyncHandler(async (req, res) => {
  const slug = String(req.params.slug || '').trim().toLowerCase();
  const blog = await Blog.findOne({ slug, status: 'PUBLISHED' }).select('_id');
  if (!blog) {
    throw notFound('Blog article not found.');
  }

  const { page, limit, skip } = parsePagination(req.query, 20, 100);
  const filter = { blogId: blog._id, status: 'APPROVED' };

  const [comments, total] = await Promise.all([
    BlogComment.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      // Strictly expose only public display name fields — NEVER email, mobile, or account internals
      .populate('userId', 'firstName lastName username avatarUrl'),
    BlogComment.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: comments.map(formatPublicComment),
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

// ---------------------------------------------------------------------------
// AUTHENTICATED USER COMMENT APIS
// ---------------------------------------------------------------------------

export const createBlogComment = asyncHandler(async (req, res) => {
  const { blogId } = req.params;
  if (!mongoose.isValidObjectId(blogId)) {
    throw badRequest('Invalid blog ID.');
  }

  const blog = await Blog.findOne({ _id: blogId, status: 'PUBLISHED' }).select('_id title slug');
  if (!blog) {
    throw notFound('Published blog article not found. Comments are only allowed on published posts.');
  }

  const cleanComment = sanitizePlainText(req.body.comment ?? '', 2000);
  if (cleanComment.length < 2) {
    throw badRequest('Comment must be at least 2 characters long.');
  }

  // Basic duplicate spam guard (same user, same blog, identical text within 2 minutes)
  const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
  const duplicate = await BlogComment.findOne({
    blogId: blog._id,
    userId: req.auth.id,
    comment: cleanComment,
    createdAt: { $gte: twoMinutesAgo },
  }).select('_id');

  if (duplicate) {
    throw conflict('You already submitted this exact comment moments ago. Please wait before posting again.');
  }

  const created = await BlogComment.create({
    blogId: blog._id,
    userId: req.auth.id,
    comment: cleanComment,
    status: 'PENDING',
    approvedAt: null,
    approvedBy: null,
  });

  res.status(201).json({
    success: true,
    message: 'Your comment has been submitted and will appear publicly after administrator approval.',
    data: {
      id: created._id.toString(),
      blogId: blog._id.toString(),
      comment: created.comment,
      status: created.status,
      createdAt: created.createdAt,
    },
  });
});

export const listMyBlogComments = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, 20, 50);
  const filter = { userId: req.auth.id };

  const [comments, total] = await Promise.all([
    BlogComment.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('blogId', 'title slug status'),
    BlogComment.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: comments.map((c) => ({
      id: c._id.toString(),
      blogId: c.blogId?._id ? c.blogId._id.toString() : null,
      blogTitle: c.blogId?.title || 'Deleted Article',
      blogSlug: c.blogId?.slug || null,
      comment: c.comment,
      status: c.status,
      createdAt: c.createdAt,
      approvedAt: c.approvedAt,
    })),
    meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });
});

// ---------------------------------------------------------------------------
// ADMIN BLOG APIS
// ---------------------------------------------------------------------------

export const listAdminBlogs = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, 10, 100);
  const filter = {};

  const search = String(req.query.search || '').trim();
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ title: regex }, { slug: regex }, { category: regex }, { author: regex }];
  }

  const status = String(req.query.status || '').trim().toUpperCase();
  if (['DRAFT', 'PUBLISHED', 'UNPUBLISHED'].includes(status)) {
    filter.status = status;
  }

  const featured = String(req.query.featured || '').trim().toLowerCase();
  if (featured === 'true') filter.isFeatured = true;
  if (featured === 'false') filter.isFeatured = false;

  const [blogs, total, commentCountsAgg] = await Promise.all([
    Blog.find(filter).sort({ updatedAt: -1, createdAt: -1 }).skip(skip).limit(limit),
    Blog.countDocuments(filter),
    BlogComment.aggregate([
      {
        $group: {
          _id: '$blogId',
          total: { $sum: 1 },
          pending: { $sum: { $cond: [{ $eq: ['$status', 'PENDING'] }, 1, 0] } },
          approved: { $sum: { $cond: [{ $eq: ['$status', 'APPROVED'] }, 1, 0] } },
        },
      },
    ]),
  ]);

  const countsMap = new Map(
    commentCountsAgg.map((row) => [
      String(row._id),
      { total: row.total, pending: row.pending, approved: row.approved },
    ])
  );

  const siteBaseUrl = getSiteBaseUrl();
  res.json({
    success: true,
    data: blogs.map((b) => {
      const formatted = formatPublicBlog(b, siteBaseUrl);
      const id = formatted.id;
      return {
        ...formatted,
        commentCounts: countsMap.get(id) || { total: 0, pending: 0, approved: 0 },
      };
    }),
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

export const getAdminBlogById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw badRequest('Invalid blog ID.');
  }

  const blog = await Blog.findById(id);
  if (!blog) {
    throw notFound('Blog post not found.');
  }

  const [totalComments, pendingComments, approvedComments] = await Promise.all([
    BlogComment.countDocuments({ blogId: blog._id }),
    BlogComment.countDocuments({ blogId: blog._id, status: 'PENDING' }),
    BlogComment.countDocuments({ blogId: blog._id, status: 'APPROVED' }),
  ]);

  const siteBaseUrl = getSiteBaseUrl();
  res.json({
    success: true,
    data: {
      ...formatPublicBlog(blog, siteBaseUrl),
      commentCounts: {
        total: totalComments,
        pending: pendingComments,
        approved: approvedComments,
      },
    },
  });
});

export const createBlog = asyncHandler(async (req, res) => {
  let sanitized;
  try {
    sanitized = sanitizeBlogPayload(req.body);
  } catch (err) {
    throw badRequest(err.message, 'VALIDATION_ERROR');
  }

  const existing = await Blog.findOne({ slug: sanitized.slug }).select('_id');
  if (existing) {
    throw conflict(`A blog with slug "${sanitized.slug}" already exists. Please choose a unique slug.`, 'DUPLICATE_SLUG');
  }

  const created = await Blog.create({
    ...sanitized,
    publishedAt: resolvePublishedAt(null, sanitized.status),
    createdBy: req.auth.id,
    updatedBy: req.auth.id,
  });

  emitContentChange({
    entityType: 'BLOG',
    entityId: String(created._id),
    eventType: created.status === 'PUBLISHED' ? 'PUBLISHED' : 'CREATED',
    affectedPath: `/blog/${created.slug}`,
    summary: `Blog created (${created.status}): ${created.title}`,
    adminId: req.auth?.id || null,
  });

  res.status(201).json({
    success: true,
    message: 'Blog created successfully.',
    data: formatPublicBlog(created, getSiteBaseUrl()),
  });
});

export const updateBlog = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw badRequest('Invalid blog ID.');
  }

  const blog = await Blog.findById(id);
  if (!blog) {
    throw notFound('Blog post not found.');
  }

  let sanitized;
  try {
    sanitized = sanitizeBlogPayload(req.body, { existingSlug: blog.slug });
  } catch (err) {
    throw badRequest(err.message, 'VALIDATION_ERROR');
  }

  const previousSlug = blog.slug;
  if (sanitized.slug !== blog.slug) {
    const duplicate = await Blog.findOne({ slug: sanitized.slug, _id: { $ne: blog._id } }).select('_id');
    if (duplicate) {
      throw conflict(`A blog with slug "${sanitized.slug}" already exists. Please choose a unique slug.`, 'DUPLICATE_SLUG');
    }
  }

  const nextPublishedAt = resolvePublishedAt(blog, sanitized.status);

  Object.assign(blog, sanitized, {
    publishedAt: nextPublishedAt,
    updatedBy: req.auth.id,
  });

  await blog.save();

  if (previousSlug && blog.slug && previousSlug !== blog.slug) {
    await recordSlugRedirect({
      entityType: 'BLOG',
      oldSlug: previousSlug,
      newSlug: blog.slug,
      targetPath: `/blog/${blog.slug}`,
      adminId: req.auth?.id || null,
    });
  }

  emitContentChange({
    entityType: 'BLOG',
    entityId: String(blog._id),
    eventType:
      previousSlug && blog.slug && previousSlug !== blog.slug
        ? 'SLUG_CHANGED'
        : blog.status === 'PUBLISHED'
          ? 'UPDATED'
          : 'UNPUBLISHED',
    affectedPath: `/blog/${blog.slug}`,
    summary: `Blog updated (${blog.status}): ${blog.title}`,
    adminId: req.auth?.id || null,
  });

  res.json({
    success: true,
    message: 'Blog updated successfully.',
    data: formatPublicBlog(blog, getSiteBaseUrl()),
  });
});

export const updateBlogStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw badRequest('Invalid blog ID.');
  }

  const blog = await Blog.findById(id);
  if (!blog) {
    throw notFound('Blog post not found.');
  }

  const nextStatus = String(req.body.status || '').toUpperCase();
  blog.status = nextStatus;
  blog.publishedAt = resolvePublishedAt(blog, nextStatus);
  blog.updatedBy = req.auth.id;
  await blog.save();

  emitContentChange({
    entityType: 'BLOG',
    entityId: String(blog._id),
    eventType: nextStatus === 'PUBLISHED' ? 'PUBLISHED' : 'UNPUBLISHED',
    affectedPath: `/blog/${blog.slug}`,
    summary: `Blog status changed to ${nextStatus}: ${blog.title}`,
    adminId: req.auth?.id || null,
  });

  res.json({
    success: true,
    message: `Blog status updated to ${nextStatus}.`,
    data: formatPublicBlog(blog, getSiteBaseUrl()),
  });
});

export const updateBlogFeatured = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw badRequest('Invalid blog ID.');
  }

  const blog = await Blog.findById(id);
  if (!blog) {
    throw notFound('Blog post not found.');
  }

  blog.isFeatured = Boolean(req.body.isFeatured);
  blog.updatedBy = req.auth.id;
  await blog.save();

  res.json({
    success: true,
    message: blog.isFeatured ? 'Blog marked as Featured.' : 'Blog removed from Featured.',
    data: formatPublicBlog(blog, getSiteBaseUrl()),
  });
});

export const deleteBlog = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw badRequest('Invalid blog ID.');
  }

  const blog = await Blog.findById(id);
  if (!blog) {
    throw notFound('Blog post not found.');
  }

  // Safely remove associated comments so no orphaned comment records remain
  const [commentDeleteResult] = await Promise.all([
    BlogComment.deleteMany({ blogId: blog._id }),
    blog.deleteOne(),
  ]);

  emitContentChange({
    entityType: 'BLOG',
    entityId: id,
    eventType: 'DELETED',
    affectedPath: `/blog/${blog.slug}`,
    summary: `Blog deleted: ${blog.title}`,
    adminId: req.auth?.id || null,
  });

  res.json({
    success: true,
    message: 'Blog and its associated comments were deleted successfully.',
    data: {
      deletedBlogId: id,
      deletedCommentsCount: commentDeleteResult.deletedCount || 0,
    },
  });
});
