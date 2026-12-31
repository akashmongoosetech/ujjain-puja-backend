import { LocalTaxiBooking } from '../models/LocalTaxiBooking.js';
import {
  sendTaxiBookingConfirmationEmail,
  sendAdminTaxiBookingAlertEmail,
  sendTaxiStatusUpdateEmail,
} from '../services/emailService.js';
import {
  onTaxiBookingCreated,
  onTaxiBookingStatusChanged,
} from '../services/notificationService.js';
import { badRequest, forbidden, notFound } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  LOCAL_TAXI_SERVICE_LABELS,
  canTransitionTravelStatus,
  escapeRegex,
  formatUserSafeLocalTaxiBooking,
  generateTravelReference,
  isValidEmail,
  normalizeMobileNumber,
  sanitizePlainText,
  validatePickupTime,
  validateTravelDate,
} from '../services/travelBookingRules.js';

async function generateUniqueTaxiReference() {
  for (let i = 0; i < 6; i += 1) {
    const candidate = generateTravelReference('TXI');
    const exists = await LocalTaxiBooking.exists({ bookingReference: candidate });
    if (!exists) return candidate;
  }
  return `TXI-${new Date().getUTCFullYear()}-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

// POST /api/v1/taxi-bookings  (alias: /api/taxi-bookings)
export const createLocalTaxiBooking = asyncHandler(async (req, res) => {
  const userId = req.auth.id;
  const serviceType = String(req.body.serviceType || '').trim().toUpperCase();
  const fullName = sanitizePlainText(req.body.fullName, 120);
  const mobileNumber = normalizeMobileNumber(req.body.mobileNumber);
  const email = String(req.body.email || '').trim().toLowerCase();
  const pickupLocation = sanitizePlainText(req.body.pickupLocation, 240);
  const destination = sanitizePlainText(req.body.destination, 200);
  const additionalRequirements = sanitizePlainText(req.body.additionalRequirements || '', 1500);
  const preferredContactMethod =
    String(req.body.preferredContactMethod || 'CALL').toUpperCase() === 'WHATSAPP'
      ? 'WHATSAPP'
      : 'CALL';
  const passengerCount = Number(req.body.passengerCount);
  const numberOfDays = Number(req.body.numberOfDays || 1);

  if (!mobileNumber) {
    throw badRequest('Please enter a valid 10-digit Indian mobile number.', 'INVALID_MOBILE');
  }
  if (!isValidEmail(email)) {
    throw badRequest('Please enter a valid email address.', 'INVALID_EMAIL');
  }

  const dateCheck = validateTravelDate(req.body.travelDate);
  if (!dateCheck.valid) {
    throw badRequest(dateCheck.reason, 'INVALID_TRAVEL_DATE');
  }

  const timeCheck = validatePickupTime(req.body.pickupTime);
  if (!timeCheck.valid) {
    throw badRequest(timeCheck.reason, 'INVALID_PICKUP_TIME');
  }

  // Prevent accidental rapid duplicate submission (same user + service + date + time within 2 minutes)
  const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
  const recentDuplicate = await LocalTaxiBooking.findOne({
    userId,
    serviceType,
    travelDate: dateCheck.dateString,
    pickupTime: timeCheck.time,
    pickupLocation,
    createdAt: { $gte: twoMinutesAgo },
  });

  if (recentDuplicate) {
    return res.status(200).json({
      success: true,
      deduplicated: true,
      message: 'Your booking request was already received. Please keep your reference number.',
      data: formatUserSafeLocalTaxiBooking(recentDuplicate),
    });
  }

  const bookingReference = await generateUniqueTaxiReference();

  const booking = await LocalTaxiBooking.create({
    bookingReference,
    userId,
    serviceType,
    fullName,
    mobileNumber,
    email,
    pickupLocation,
    destination,
    travelDate: dateCheck.dateString,
    travelDateSort: dateCheck.sortDate,
    pickupTime: timeCheck.time,
    passengerCount,
    numberOfDays,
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
        note: 'Booking request submitted online.',
      },
    ],
  });

  await onTaxiBookingCreated({ booking });

  return res.status(201).json({
    success: true,
    message:
      'Your local sightseeing taxi request has been submitted. Our team will contact you shortly to confirm availability.',
    data: formatUserSafeLocalTaxiBooking(booking),
  });
});

// GET /api/v1/taxi-bookings/my-bookings
export const listMyLocalTaxiBookings = asyncHandler(async (req, res) => {
  const bookings = await LocalTaxiBooking.find({ userId: req.auth.id })
    .sort({ createdAt: -1 })
    .limit(100);

  return res.json({
    success: true,
    data: bookings.map(formatUserSafeLocalTaxiBooking),
  });
});

// GET /api/v1/taxi-bookings/:id
export const getMyLocalTaxiBookingById = asyncHandler(async (req, res) => {
  const booking = await LocalTaxiBooking.findById(req.params.id);
  if (!booking) {
    throw notFound('Local taxi booking not found.');
  }
  if (String(booking.userId) !== req.auth.id) {
    throw forbidden('You do not have permission to view this booking.');
  }
  return res.json({
    success: true,
    data: formatUserSafeLocalTaxiBooking(booking),
  });
});

// GET /api/v1/admin/taxi-bookings
export const listAdminLocalTaxiBookings = asyncHandler(async (req, res) => {
  const {
    search = '',
    serviceType = 'ALL',
    bookingStatus = 'ALL',
    travelDate = '',
    page = 1,
    limit = 20,
  } = req.query;

  const filter = {};
  if (serviceType && serviceType !== 'ALL') {
    filter.serviceType = String(serviceType).toUpperCase();
  }
  if (bookingStatus && bookingStatus !== 'ALL') {
    filter.bookingStatus = String(bookingStatus).toUpperCase();
  }
  if (travelDate) {
    filter.travelDate = String(travelDate).trim();
  }

  const trimmedSearch = String(search || '').trim();
  if (trimmedSearch) {
    const safe = escapeRegex(trimmedSearch);
    const re = new RegExp(safe, 'i');
    filter.$or = [{ bookingReference: re }, { fullName: re }, { mobileNumber: re }, { email: re }];
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
  const skip = (pageNum - 1) * limitNum;

  const [items, total, counts] = await Promise.all([
    LocalTaxiBooking.find(filter)
      .select('+adminNotes +statusHistory')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum),
    LocalTaxiBooking.countDocuments(filter),
    LocalTaxiBooking.aggregate([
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

// GET /api/v1/admin/taxi-bookings/:id
export const getAdminLocalTaxiBookingById = asyncHandler(async (req, res) => {
  const booking = await LocalTaxiBooking.findById(req.params.id).select('+adminNotes +statusHistory');
  if (!booking) {
    throw notFound('Local taxi booking not found.');
  }
  return res.json({
    success: true,
    data: booking.toJSON(),
  });
});

// PATCH /api/v1/admin/taxi-bookings/:id/status
export const updateLocalTaxiBookingStatus = asyncHandler(async (req, res) => {
  const booking = await LocalTaxiBooking.findById(req.params.id).select('+adminNotes +statusHistory');
  if (!booking) {
    throw notFound('Local taxi booking not found.');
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

  await onTaxiBookingStatusChanged({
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

// PATCH /api/v1/admin/taxi-bookings/:id/notes
export const updateLocalTaxiBookingNotes = asyncHandler(async (req, res) => {
  const booking = await LocalTaxiBooking.findById(req.params.id).select('+adminNotes +statusHistory');
  if (!booking) {
    throw notFound('Local taxi booking not found.');
  }
  booking.adminNotes = sanitizePlainText(req.body.adminNotes || '', 2000);
  await booking.save();

  return res.json({
    success: true,
    message: 'Internal admin notes saved.',
    data: booking.toJSON(),
  });
});

// DELETE /api/v1/admin/taxi-bookings/:id
export const deleteLocalTaxiBooking = asyncHandler(async (req, res) => {
  const booking = await LocalTaxiBooking.findByIdAndDelete(req.params.id);
  if (!booking) {
    throw notFound('Local taxi booking not found.');
  }
  return res.json({
    success: true,
    message: 'Local taxi booking deleted successfully.',
    data: { id: req.params.id, bookingReference: booking.bookingReference },
  });
});
