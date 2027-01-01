import { Setting } from '../models/Setting.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { scheduleBackgroundSync, syncPublicSettingsKnowledge } from '../services/rag/knowledgeSyncService.js';

export const getPlatformSettings = asyncHandler(async (_req, res) => {
  let settings = await Setting.findOne({ key: 'platform' });
  if (!settings) {
    settings = await Setting.create({ key: 'platform' });
  }
  res.json({ success: true, data: settings.toJSON() });
});

export const updatePlatformSettings = asyncHandler(async (req, res) => {
  const allowed = [
    // Business Identity
    'platformName',
    'sanskritTag',
    // Contact Details
    'supportPhone',
    'supportPhoneRaw',
    'supportPhoneInternational',
    'supportEmail',
    'supportEmailReplyTo',
    // WhatsApp
    'whatsappNumber',
    'whatsappNumberDisplay',
    'whatsappNumberRaw',
    // Address
    'addressLine1',
    'addressLine2',
    'addressCountry',
    'addressFull',
    'addressGoogleMapsQuery',
    'addressGoogleMapsUrl',
    'addressCoordinates',
    // Business Hours
    'hoursWeekdays',
    'hoursSaturday',
    'hoursSunday',
    'hoursTimezone',
    // Existing settings
    'taxRatePercent',
    'arrangementFeeInr',
    'maintenanceMode',
    'allowNewRegistrations',
    'announcementBanner',
  ];
  const patch = {};
  for (const key of allowed) {
    if (req.body[key] !== undefined) patch[key] = req.body[key];
  }

  const settings = await Setting.findOneAndUpdate(
    { key: 'platform' },
    { $set: patch },
    { upsert: true, new: true, runValidators: true }
  );

  scheduleBackgroundSync('settings:platform-updated', () => syncPublicSettingsKnowledge());
  res.json({ success: true, data: settings.toJSON() });
});
