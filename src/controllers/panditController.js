import { Pandit } from '../models/Pandit.js';
import { Booking } from '../models/Booking.js';
import { buildPublicUploadPath, safeDeleteUpload } from '../middleware/upload.js';
import { badRequest, notFound } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  deleteKnowledgeDocument,
  scheduleBackgroundSync,
  syncPanditById,
} from '../services/rag/knowledgeSyncService.js';

function parseListField(value) {
  if (Array.isArray(value)) return value.map((s) => String(s).trim()).filter(Boolean);
  return String(value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export const listPandits = asyncHandler(async (req, res) => {
  const { status, availability } = req.query;
  const filter = {};
  if (status === 'ACTIVE' || status === 'INACTIVE') filter.status = status;
  if (['AVAILABLE', 'BUSY', 'ON_LEAVE'].includes(availability)) filter.availability = availability;

  const pandits = await Pandit.find(filter).sort({ createdAt: -1 });
  const counts = await Booking.aggregate([
    { $match: { assignedPanditId: { $ne: null }, status: { $nin: ['CANCELLED', 'REJECTED'] } } },
    { $group: { _id: '$assignedPanditId', count: { $sum: 1 } } },
  ]);
  const countMap = new Map(counts.map((c) => [c._id.toString(), c.count]));

  res.json({
    success: true,
    data: pandits.map((p) => ({ ...p.toJSON(), assignedBookingCount: countMap.get(p._id.toString()) || 0 })),
  });
});

export const getPandit = asyncHandler(async (req, res) => {
  const pandit = await Pandit.findById(req.params.id);
  if (!pandit) throw notFound('Pandit not found.');
  const assignedBookings = await Booking.find({ assignedPanditId: pandit._id }).sort({ confirmedDate: 1 });
  res.json({
    success: true,
    data: { pandit: pandit.toJSON(), assignedBookings: assignedBookings.map((b) => b.toJSON()) },
  });
});

export const createPandit = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw badRequest('Profile picture is required when adding a pandit.', 'AVATAR_REQUIRED');
  }
  const specialization = parseListField(req.body.specialization);
  const languages = parseListField(req.body.languages);
  if (specialization.length === 0) throw badRequest('At least one specialization is required.');
  if (languages.length === 0) throw badRequest('At least one language is required.');

  const pandit = await Pandit.create({
    name: String(req.body.name || '').trim(),
    avatarUrl: buildPublicUploadPath('pandits', req.file.filename),
    experienceYears: Number(req.body.experienceYears),
    mobile: String(req.body.mobile || '').trim(),
    address: String(req.body.address || '').trim(),
    specialization,
    languages,
    availability: req.body.availability || 'AVAILABLE',
    status: req.body.status || 'ACTIVE',
    bio: String(req.body.bio || '').trim(),
  });

  scheduleBackgroundSync(`pandit:create:${pandit._id}`, () => syncPanditById(pandit._id));
  res.status(201).json({ success: true, data: pandit.toJSON() });
});

export const updatePandit = asyncHandler(async (req, res) => {
  const pandit = await Pandit.findById(req.params.id);
  if (!pandit) throw notFound('Pandit not found.');

  if (req.body.name !== undefined) pandit.name = String(req.body.name).trim();
  if (req.body.experienceYears !== undefined) pandit.experienceYears = Number(req.body.experienceYears);
  if (req.body.mobile !== undefined) pandit.mobile = String(req.body.mobile).trim();
  if (req.body.address !== undefined) pandit.address = String(req.body.address).trim();
  if (req.body.bio !== undefined) pandit.bio = String(req.body.bio).trim();
  if (req.body.specialization !== undefined) {
    const list = parseListField(req.body.specialization);
    if (list.length === 0) throw badRequest('At least one specialization is required.');
    pandit.specialization = list;
  }
  if (req.body.languages !== undefined) {
    const list = parseListField(req.body.languages);
    if (list.length === 0) throw badRequest('At least one language is required.');
    pandit.languages = list;
  }
  if (['AVAILABLE', 'BUSY', 'ON_LEAVE'].includes(req.body.availability)) {
    pandit.availability = req.body.availability;
  }
  if (req.body.status === 'ACTIVE' || req.body.status === 'INACTIVE') {
    pandit.status = req.body.status;
  }
  if (req.file) {
    const prev = pandit.avatarUrl;
    pandit.avatarUrl = buildPublicUploadPath('pandits', req.file.filename);
    safeDeleteUpload(prev);
  }

  await pandit.save();
  scheduleBackgroundSync(`pandit:update:${pandit._id}`, () => syncPanditById(pandit._id));
  res.json({ success: true, data: pandit.toJSON() });
});

export const deletePandit = asyncHandler(async (req, res) => {
  const pandit = await Pandit.findById(req.params.id);
  if (!pandit) throw notFound('Pandit not found.');

  // Detach from open bookings; preserve completed history
  await Booking.updateMany(
    { assignedPanditId: pandit._id, status: { $nin: ['COMPLETED', 'CANCELLED', 'REJECTED'] } },
    { $set: { assignedPanditId: null } }
  );

  const panditId = pandit._id.toString();
  safeDeleteUpload(pandit.avatarUrl);
  await pandit.deleteOne();
  scheduleBackgroundSync(`pandit:delete:${panditId}`, () => deleteKnowledgeDocument('PANDIT', panditId));

  res.json({ success: true, message: 'Pandit deleted successfully.' });
});
