import { CustomerQuery } from '../models/CustomerQuery.js';
import { ChatbotSettings } from '../models/ChatbotSettings.js';
import { notFound } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getOrCreateChatbotSettings } from '../services/chatbot/chatService.js';
import { scheduleBackgroundSync, syncPublicSettingsKnowledge } from '../services/rag/knowledgeSyncService.js';

export const listCustomerQueriesAdmin = asyncHandler(async (req, res) => {
  const { status, search = '', page = 1, limit = 25 } = req.query;
  const filter = {};
  if (['PENDING', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'].includes(status)) {
    filter.status = status;
  }
  if (String(search).trim()) {
    const safe = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = new RegExp(safe, 'i');
    filter.$or = [{ referenceId: rx }, { fullName: rx }, { email: rx }, { mobile: rx }, { query: rx }];
  }

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));

  const [rows, total, counts] = await Promise.all([
    CustomerQuery.find(filter)
      .select('+internalRemarks')
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit),
    CustomerQuery.countDocuments(filter),
    CustomerQuery.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);

  const statusCounts = { PENDING: 0, IN_PROGRESS: 0, RESOLVED: 0, CLOSED: 0 };
  for (const row of counts) {
    statusCounts[row._id] = row.count;
  }

  res.json({
    success: true,
    data: rows.map((q) => q.toJSON()),
    statusCounts,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  });
});

export const updateCustomerQueryAdmin = asyncHandler(async (req, res) => {
  const doc = await CustomerQuery.findById(req.params.id).select('+internalRemarks');
  if (!doc) throw notFound('Customer query not found.');

  if (req.body.status !== undefined) {
    doc.status = req.body.status;
  }
  if (req.body.internalRemarks !== undefined) {
    doc.internalRemarks = String(req.body.internalRemarks).trim();
  }

  await doc.save();
  res.json({ success: true, data: doc.toJSON() });
});

export const deleteCustomerQueryAdmin = asyncHandler(async (req, res) => {
  const doc = await CustomerQuery.findByIdAndDelete(req.params.id);
  if (!doc) throw notFound('Customer query not found.');
  res.json({ success: true, message: 'Customer query deleted.' });
});

export const getAdminChatbotSettings = asyncHandler(async (_req, res) => {
  const settings = await getOrCreateChatbotSettings();
  res.json({ success: true, data: settings.toJSON() });
});

export const updateAdminChatbotSettings = asyncHandler(async (req, res) => {
  const allowed = [
    'enabled',
    'assistantName',
    'welcomeMessage',
    'fallbackMessage',
    'contactNumber',
    'whatsappNumber',
    'supportEmail',
    'suggestedQuestions',
    'businessInfo',
    'publicFaqs',
    'allowGeneralKnowledge',
    'minRelevanceScore',
    'maxContextDocs',
    'maxHistoryMessages',
  ];

  const patch = {};
  for (const key of allowed) {
    if (req.body[key] !== undefined) patch[key] = req.body[key];
  }

  const settings = await ChatbotSettings.findOneAndUpdate(
    { key: 'default' },
    { $set: patch },
    { upsert: true, new: true, runValidators: true }
  );

  // System B: Re-index business info, contact details, and public FAQs asynchronously
  scheduleBackgroundSync('settings:chatbot-updated', () => syncPublicSettingsKnowledge());

  res.json({ success: true, data: settings.toJSON() });
});
