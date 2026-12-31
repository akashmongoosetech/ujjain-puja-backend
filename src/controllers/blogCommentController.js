import mongoose from 'mongoose';
import { BlogComment } from '../models/BlogComment.js';
import { badRequest, notFound } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function escapeRegex(value = '') {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatAdminComment(doc) {
  const user = doc.userId;
  const blog = doc.blogId;
  return {
    id: doc._id.toString(),
    blogId: blog?._id ? blog._id.toString() : String(doc.blogId || ''),
    blogTitle: blog?.title || 'Deleted Blog',
    blogSlug: blog?.slug || '',
    userId: user?._id ? user._id.toString() : String(doc.userId || ''),
    commenterName: user
      ? [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.username || 'Devotee'
      : 'Deleted User',
    commenterEmail: user?.email || '',
    commenterUsername: user?.username || '',
    commenterAvatar: user?.avatarUrl || '',
    comment: doc.comment,
    status: doc.status,
    approvedAt: doc.approvedAt || null,
    approvedBy: doc.approvedBy
      ? {
          id: doc.approvedBy._id ? doc.approvedBy._id.toString() : String(doc.approvedBy),
          fullName: doc.approvedBy.fullName || 'Administrator',
        }
      : null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export const listCommentsAdmin = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit || '20'), 10) || 20));
  const skip = (page - 1) * limit;

  const filter = {};
  const status = String(req.query.status || '').trim().toUpperCase();
  if (['PENDING', 'APPROVED', 'REJECTED'].includes(status)) {
    filter.status = status;
  }

  const blogId = String(req.query.blogId || '').trim();
  if (blogId) {
    if (!mongoose.isValidObjectId(blogId)) {
      throw badRequest('Invalid blogId filter.');
    }
    filter.blogId = new mongoose.Types.ObjectId(blogId);
  }

  const search = String(req.query.search || '').trim();
  if (search) {
    filter.comment = new RegExp(escapeRegex(search), 'i');
  }

  const [comments, total, summaryAgg] = await Promise.all([
    BlogComment.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('blogId', 'title slug status')
      .populate('userId', 'firstName lastName username email avatarUrl')
      .populate('approvedBy', 'fullName'),
    BlogComment.countDocuments(filter),
    BlogComment.aggregate([
      ...(filter.blogId ? [{ $match: { blogId: filter.blogId } }] : []),
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  const statusCounts = { PENDING: 0, APPROVED: 0, REJECTED: 0, TOTAL: 0 };
  for (const row of summaryAgg) {
    if (row._id in statusCounts) {
      statusCounts[row._id] = row.count;
      statusCounts.TOTAL += row.count;
    }
  }

  res.json({
    success: true,
    data: comments.map(formatAdminComment),
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      statusCounts,
    },
  });
});

export const getCommentByIdAdmin = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw badRequest('Invalid comment ID.');
  }

  const doc = await BlogComment.findById(id)
    .populate('blogId', 'title slug status')
    .populate('userId', 'firstName lastName username email avatarUrl')
    .populate('approvedBy', 'fullName');

  if (!doc) {
    throw notFound('Blog comment not found.');
  }

  res.json({
    success: true,
    data: formatAdminComment(doc),
  });
});

export const approveComment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw badRequest('Invalid comment ID.');
  }

  const doc = await BlogComment.findById(id);
  if (!doc) {
    throw notFound('Blog comment not found.');
  }

  doc.status = 'APPROVED';
  doc.approvedAt = new Date();
  doc.approvedBy = req.auth.id;
  await doc.save();

  await doc.populate([
    { path: 'blogId', select: 'title slug status' },
    { path: 'userId', select: 'firstName lastName username email avatarUrl' },
    { path: 'approvedBy', select: 'fullName' },
  ]);

  res.json({
    success: true,
    message: 'Comment approved and is now visible on the blog page.',
    data: formatAdminComment(doc),
  });
});

export const rejectComment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw badRequest('Invalid comment ID.');
  }

  const doc = await BlogComment.findById(id);
  if (!doc) {
    throw notFound('Blog comment not found.');
  }

  doc.status = 'REJECTED';
  doc.approvedAt = null;
  doc.approvedBy = null;
  await doc.save();

  await doc.populate([
    { path: 'blogId', select: 'title slug status' },
    { path: 'userId', select: 'firstName lastName username email avatarUrl' },
  ]);

  res.json({
    success: true,
    message: 'Comment rejected and hidden from public view.',
    data: formatAdminComment(doc),
  });
});

export const deleteComment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw badRequest('Invalid comment ID.');
  }

  const doc = await BlogComment.findByIdAndDelete(id);
  if (!doc) {
    throw notFound('Blog comment not found.');
  }

  res.json({
    success: true,
    message: 'Comment deleted permanently.',
    data: { deletedCommentId: id },
  });
});
