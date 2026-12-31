import { LongDistanceCabBooking } from '../models/LongDistanceCabBooking.js';
import {
  sendLongDistanceCabBookingConfirmationEmail,
  sendAdminLongDistanceCabBookingAlertEmail,
  sendLongDistanceCabStatusUpdateEmail,
} from '../services/emailService.js';
import {
  onLongDistanceCabBookingCreated,
  onLongDistanceCabBookingStatusChanged,
} from '../services/notificationService.js';
import { badRequest, forbidden, notFound } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  canTransitionTravelStatus,
  escapeRegex,
  formatUserSafeCabBooking,
  generateTravelReference,
  isValidEmail,
  normalizeMobileNumber,
  sanitizePlainText,
  validatePickupTime,
  validateReturnDate,
  validateRouteCities,
  validateTravelDate,
} from '../services/travelBookingRules.js';

async function generateUniqueCabReference() {
  for (let i = 0; i < 6; i += 1) {
    const candidate = generateTravelReference('CAB');
    const exists = await LongDistanceCabBooking.exists({ bookingReference: candidate });
    if (!exists) return candidate;
  }
  return `CAB-${new Date().getUTCFullYear()}-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

// POST /api/v1/cab-bookings  (alias: /api/cab-bookings)
export const createLongDistanceCabBooking = asyncHandler(async (req, res) => {
  const userId = req.auth.id;
  const fullName = sanitizePlainText(req.body.fullName, 120);
  const mobileNumber = normalizeMobileNumber(req.body.mobileNumber);
  const email = String(req.body.email || '').trim().toLowerCase();
  const pickupAddress = sanitizePlainText(req.body.pickupAddress, 300);
  const dropAddress = sanitizePlainText(req.body.dropAddress, 300);
  const luggageDetails = sanitizePlainText(req.body.luggageDetails || '', 500);
  const cabPreference = String(req.body.cabPreference || 'ANY').toUpperCase();
  const additionalRequirements = sanitizePlainText(req.body.additionalRequirements || '', 1500);
  const preferredContactMethod =
    String(req.body.preferredContactMethod || 'CALL').toUpperCase() === 'WHATSAPP'
      ? 'WHATSAPP'
      : 'CALL';
  const passengerCount = Number(req.body.passengerCount);
  const returnJourneyRequired = Boolean(req.body.returnJourneyRequired);

  if (!mobileNumber) {
    throw badRequest('Please enter a valid 10-digit Indian mobile number.', 'INVALID_MOBILE');
  }
  if (!isValidEmail(email)) {
    throw badRequest('Please enter a valid email address.', 'INVALID_EMAIL');
  }

  const routeCheck = validateRouteCities(req.body.pickupCity, req.body.dropCity);
  if (!routeCheck.valid) {
    throw badRequest(routeCheck.reason, 'INVALID_ROUTE');
  }

  const dateCheck = validateTravelDate(req.body.journeyDate);
  if (!dateCheck.valid) {
    throw badRequest(dateCheck.reason, 'INVALID_JOURNEY_DATE');
  }

  const timeCheck = validatePickupTime(req.body.pickupTime);
  if (!timeCheck.valid) {
    throw badRequest(timeCheck.reason, 'INVALID_PICKUP_TIME');
  }

  const returnCheck = validateReturnDate(
    returnJourneyRequired,
    dateCheck.dateString,
    req.body.returnDate
  );
  if (!returnCheck.valid) {
    throw badRequest(returnCheck.reason, 'INVALID_RETURN_DATE');
  }

  // Prevent rapid duplicate submissions (same user + route + date + time within 2 minutes)
  const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
  const recentDuplicate = await LongDistanceCabBooking.findOne({
    userId,
    pickupCity: routeCheck.pickupCity,
    dropCity: routeCheck.dropCity,
    journeyDate: dateCheck.dateString,
    pickupTime: timeCheck.time,
    createdAt: { $gte: twoMinutesAgo },
  });

  if (recentDuplicate) {
    return res.status(200).json({
      success: true,
      deduplicated: true,
      message: 'Your cab booking request was already received. Please keep your reference number.',
      data: formatUserSafeCabBooking(recentDuplicate),
    });
  }

  const bookingReference = await generateUniqueCabReference();

  const booking = await LongDistanceCabBooking.create({
    bookingReference,
    userId,
    fullName,
    mobileNumber,
    email,
    pickupCity: routeCheck.pickupCity,
    dropCity: routeCheck.dropCity,
    pickupAddress,
    dropAddress,
    journeyDate: dateCheck.dateString,
    journeyDateSort: dateCheck.sortDate,
    pickupTime: timeCheck.time,
    returnJourneyRequired,
    returnDate: returnCheck.dateString,
    returnDateSort: returnCheck.sortDate,
    passengerCount,
    luggageDetails,
    cabPreference,
    additionalRequirements,
    preferredContactMethod,
    bookingStatus: 'PENDING',
    statusHistory: [
      {
        oldStatus: '',
        newStatus: 'PENDING',
        changedBy: null,
        changedByName: 'Devotee Request',
        updatedAt: new Date(),
        note: 'Long-distance cab booking request submitted online.',
      },
    ],
  });

  await onLongDistanceCabBookingCreated({ booking });

  return res.status(201).json({
    success: true,
    message:
      'Your long-distance cab booking request has been submitted. Our team will contact you shortly to confirm availability and fare details.',
    data: formatUserSafeCabBooking(booking),
  });
});

// GET /api/v1/cab-bookings/my-bookings
export const listMyCabBookings = asyncHandler(async (req, res) => {
  const bookings = await LongDistanceCabBooking.find({ userId: req.auth.id })
    .sort({ createdAt: -1 })
    .limit(100);

  return res.json({
    success: true,
    data: bookings.map(formatUserSafeCabBooking),
  });
});

// GET /api/v1/cab-bookings/:id
export const getMyCabBookingById = asyncHandler(async (req, res) => {
  const booking = await LongDistanceCabBooking.findById(req.params.id);
  if (!booking) {
    throw notFound('Cab booking not found.');
  }
  if (String(booking.userId) !== req.auth.id) {
    throw forbidden('You do not have permission to view this booking.');
  }
  return res.json({
    success: true,
    data: formatUserSafeCabBooking(booking),
  });
});

// GET /api/v1/admin/cab-bookings
export const listAdminCabBookings = asyncHandler(async (req, res) => {
  const {
    search = '',
    pickupCity = '',
    dropCity = '',
    bookingStatus = 'ALL',
    journeyDate = '',
    page = 1,
    limit = 20,
  } = req.query;

  const filter = {};
  if (pickupCity && pickupCity !== 'ALL') {
    filter.pickupCity = new RegExp(`^${escapeRegex(String(pickupCity).trim())}$`, 'i');
  }
  if (dropCity && dropCity !== 'ALL') {
    filter.dropCity = new RegExp(`^${escapeRegex(String(dropCity).trim())}$`, 'i');
  }
  if (bookingStatus && bookingStatus !== 'ALL') {
    filter.bookingStatus = String(bookingStatus).toUpperCase();
  }
  if (journeyDate) {
    filter.journeyDate = String(journeyDate).trim();
  }

  const trimmedSearch = String(search || '').trim();
  if (trimmedSearch) {
    const safe = escapeRegex(trimmedSearch);
    const re = new RegExp(safe, 'i');
    filter.$or = [
      { bookingReference: re },
      { fullName: re },
      { mobileNumber: re },
      { email: re },
      { pickupCity: re },
      { dropCity: re },
    ];
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
  const skip = (pageNum - 1) * limitNum;

  const [items, total, counts] = await Promise.all([
    LongDistanceCabBooking.find(filter)
      .select('+adminNotes +statusHistory')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum),
    LongDistanceCabBooking.countDocuments(filter),
    LongDistanceCabBooking.aggregate([
      { $group: { _id: '$bookingStatus', count: { $sum: 1 } } },
    ]),
  ]);

  const summary = {
    total: 0,
    pending: 0,
    contacted: 0,
    confirmed: 0,
    completed: 0,
    cancelled: 0,
  };
  for (const row of counts) {
    summary.total += row.count;
    const key = String(row._id || '').toLowerCase();
    if (key in summary) summary[key] = row.count;
  }

  return res.json({
    success: true,
    data: items.map((doc) => doc.toJSON()),
    meta: {
      page: pageNum,
      limit: limitNum,
      total,
      totalPages: Math.max(1, Math.ceil(total / limitNum)),
      summary,
    },
  });
});

// GET /api/v1/admin/cab-bookings/:id
export const getAdminCabBookingById = asyncHandler(async (req, res) => {
  const booking = await LongDistanceCabBooking.findById(req.params.id).select(
    '+adminNotes +statusHistory'
  );
  if (!booking) {
    throw notFound('Cab booking not found.');
  }
  return res.json({
    success: true,
    data: booking.toJSON(),
  });
});

// PATCH /api/v1/admin/cab-bookings/:id/status
export const updateCabBookingStatus = asyncHandler(async (req, res) => {
  const booking = await LongDistanceCabBooking.findById(req.params.id).select(
    '+adminNotes +statusHistory'
  );
  if (!booking) {
    throw notFound('Cab booking not found.');
  }

  const nextStatus = String(req.body.status || '').toUpperCase();
  const note = sanitizePlainText(req.body.note || '', 500);
  const check = canTransitionTravelStatus(booking.bookingStatus, nextStatus);
  if (!check.ok) {
    throw badRequest(check.message, check.code);
  }

  const oldStatus = booking.bookingStatus;
  booking.bookingStatus = nextStatus;
  booking.statusHistory.push({
    oldStatus,
    newStatus: nextStatus,
    changedBy: req.auth.id,
    changedByName: req.auth.account?.fullName || 'Administrator',
    updatedAt: new Date(),
    note,
  });
  await booking.save();

  await onLongDistanceCabBookingStatusChanged({
    booking,
    oldStatus,
    newStatus: nextStatus,
    note,
  }).catch(() => {});

  return res.json({
    success: true,
    message: `Booking status updated to ${nextStatus}.`,
    data: booking.toJSON(),
  });
});

// PATCH /api/v1/admin/cab-bookings/:id/notes
export const updateCabBookingNotes = asyncHandler(async (req, res) => {
  const booking = await LongDistanceCabBooking.findById(req.params.id).select(
    '+adminNotes +statusHistory'
  );
  if (!booking) {
    throw notFound('Cab booking not found.');
  }
  booking.adminNotes = sanitizePlainText(req.body.adminNotes || '', 2000);
  await booking.save();

  return res.json({
    success: true,
    message: 'Internal admin notes saved.',
    data: booking.toJSON(),
  });
});

// DELETE /api/v1/admin/cab-bookings/:id
export const deleteCabBooking = asyncHandler(async (req, res) => {
  const booking = await LongDistanceCabBooking.findByIdAndDelete(req.params.id);
  if (!booking) {
    throw notFound('Cab booking not found.');
  }
  return res.json({
    success: true,
    message: 'Cab booking deleted successfully.',
    data: { id: req.params.id, bookingReference: booking.bookingReference },
  });
});
