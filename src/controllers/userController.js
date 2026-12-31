import { User } from '../models/User.js';
import { Booking } from '../models/Booking.js';
import { hashSecret, verifySecret } from '../services/otpService.js';
import { buildPublicUploadPath, safeDeleteUpload } from '../middleware/upload.js';
import { badRequest, conflict, notFound } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { normalizeIdentifier } from '../utils/slug.js';

export const getMyProfile = asyncHandler(async (req, res) => {
  res.json({ success: true, data: req.auth.account.toJSON() });
});

export const updateMyProfile = asyncHandler(async (req, res) => {
  const user = await User.findById(req.auth.id);
  if (!user || user.deletedAt) throw notFound('User not found.');

  const { firstName, lastName, email, mobile, address } = req.body;
  if (email) {
    const cleanEmail = normalizeIdentifier(email);
    const dup = await User.findOne({ _id: { $ne: user._id }, email: cleanEmail, deletedAt: null });
    if (dup) throw conflict('That email address is already in use.');
    user.email = cleanEmail;
  }
  if (firstName !== undefined) user.firstName = String(firstName).trim();
  if (lastName !== undefined) user.lastName = String(lastName).trim();
  if (mobile !== undefined) user.mobile = String(mobile).trim();
  if (address !== undefined) user.address = String(address).trim();

  if (req.file) {
    const prev = user.avatarUrl;
    user.avatarUrl = buildPublicUploadPath('users', req.file.filename);
    safeDeleteUpload(prev);
  }

  await user.save();
  res.json({ success: true, data: user.toJSON() });
});

export const changeMyPassword = asyncHandler(async (req, res) => {
  const user = await User.findById(req.auth.id).select('+passwordHash');
  if (!user || user.deletedAt) throw notFound('User not found.');

  const ok = await verifySecret(req.body.currentPassword, user.passwordHash);
  if (!ok) throw badRequest('Current password is incorrect.');

  user.passwordHash = await hashSecret(req.body.newPassword);
  await user.save();
  res.json({ success: true, message: 'Password updated successfully.' });
});

// ── Admin User Management ─────────────────────────────────────────────────────
export const listUsersAdmin = asyncHandler(async (req, res) => {
  const { search = '', status = 'ALL', page = 1, limit = 20 } = req.query;
  const filter = { deletedAt: null };
  if (status === 'ACTIVE' || status === 'INACTIVE') filter.status = status;

  if (String(search).trim()) {
    const safe = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = new RegExp(safe, 'i');
    filter.$or = [{ firstName: rx }, { lastName: rx }, { username: rx }, { email: rx }, { mobile: rx }];
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));

  const [users, total] = await Promise.all([
    User.find(filter)
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum),
    User.countDocuments(filter),
  ]);

  const userIds = users.map((u) => u._id);
  const counts = await Booking.aggregate([
    { $match: { userId: { $in: userIds } } },
    { $group: { _id: '$userId', count: { $sum: 1 } } },
  ]);
  const countMap = new Map(counts.map((c) => [c._id.toString(), c.count]));

  res.json({
    success: true,
    data: users.map((u) => ({
      ...u.toJSON(),
      bookingCount: countMap.get(u._id.toString()) || 0,
    })),
    pagination: { page: pageNum, limit: limitNum, total, totalPages: Math.ceil(total / limitNum) },
  });
});

export const getUserAdmin = asyncHandler(async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, deletedAt: null });
  if (!user) throw notFound('User not found.');
  const bookings = await Booking.find({ userId: user._id }).sort({ createdAt: -1 });
  res.json({
    success: true,
    data: {
      user: user.toJSON(),
      bookings: bookings.map((b) => b.toJSON()),
    },
  });
});

export const updateUserAdmin = asyncHandler(async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, deletedAt: null });
  if (!user) throw notFound('User not found.');

  const { firstName, lastName, username, email, mobile, address, status, newPassword } = req.body;

  if (username !== undefined) {
    const cleanUsername = normalizeIdentifier(username);
    const dup = await User.findOne({ _id: { $ne: user._id }, username: cleanUsername, deletedAt: null });
    if (dup) throw conflict('Username is already taken by another user.');
    user.username = cleanUsername;
  }
  if (email !== undefined) {
    const cleanEmail = normalizeIdentifier(email);
    const dup = await User.findOne({ _id: { $ne: user._id }, email: cleanEmail, deletedAt: null });
    if (dup) throw conflict('Email address is already registered to another user.');
    user.email = cleanEmail;
  }
  if (firstName !== undefined) user.firstName = String(firstName).trim();
  if (lastName !== undefined) user.lastName = String(lastName).trim();
  if (mobile !== undefined) user.mobile = String(mobile).trim();
  if (address !== undefined) user.address = String(address).trim();
  if (status === 'ACTIVE' || status === 'INACTIVE') user.status = status;

  if (newPassword && String(newPassword).trim()) {
    user.passwordHash = await hashSecret(String(newPassword));
  }
  if (req.file) {
    const prev = user.avatarUrl;
    user.avatarUrl = buildPublicUploadPath('users', req.file.filename);
    safeDeleteUpload(prev);
  }

  await user.save();
  res.json({ success: true, data: user.toJSON() });
});

export const toggleUserStatusAdmin = asyncHandler(async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, deletedAt: null });
  if (!user) throw notFound('User not found.');
  const nextStatus = req.body.status === 'ACTIVE' || req.body.status === 'INACTIVE'
    ? req.body.status
    : user.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
  user.status = nextStatus;
  await user.save();
  res.json({ success: true, data: user.toJSON() });
});

export const deleteUserAdmin = asyncHandler(async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, deletedAt: null });
  if (!user) throw notFound('User not found.');

  // Soft delete preserves booking audit history safely
  user.deletedAt = new Date();
  user.status = 'INACTIVE';
  await user.save();

  res.json({ success: true, message: 'User account deleted successfully.' });
});
