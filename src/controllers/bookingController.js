import { Booking } from '../models/Booking.js';
import { Payment } from '../models/Payment.js';
import { Puja } from '../models/Puja.js';
import { Setting } from '../models/Setting.js';
import mongoose from 'mongoose';
import {
  onPujaBookingCreated,
  onPujaBookingStatusChanged,
  onPaymentVerified,
} from '../services/notificationService.js';
import {
  BOOKING_CONFIRMED_OR_LATER,
  evaluateBookingPaymentPolicy,
  isCashPaymentMethod,
} from '../services/paymentRules.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function isSafeHttpsUrl(url) {
  if (!url) return true;
  try {
    const parsed = new URL(String(url).trim());
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function sanitizeBookingForRole(doc, role) {
  const json = doc.toJSON();
  if (role !== 'ADMIN') {
    delete json.internalNotes;
    // Only reveal online meeting link when booking is confirmed/scheduled/live
    if (
      json.onlineDetails &&
      !['CONFIRMED', 'PANDIT_ASSIGNED', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED'].includes(json.status)
    ) {
      delete json.onlineDetails.meetingLink;
    }
  }
  return json;
}

export const createBooking = asyncHandler(async (req, res) => {
  const { pujaId, pujaSlug, packageId, pujaMode, preferredDate, preferredTime, devoteeDetails, streamingPlatform, paymentMethod } = req.body;

  const puja = pujaId
    ? await Puja.findById(pujaId)
    : await Puja.findOne({ slug: String(pujaSlug || '').toLowerCase() });
  if (!puja) throw notFound('Selected puja was not found.');

  const cfg = puja.modeConfig;
  if (pujaMode === 'ONLINE' && !cfg.onlineEnabled) {
    throw badRequest('Online Puja is not enabled for this ritual.', 'MODE_UNAVAILABLE');
  }
  if (pujaMode === 'OFFLINE' && !cfg.offlineEnabled) {
    throw badRequest('Offline Puja is not enabled for this ritual.', 'MODE_UNAVAILABLE');
  }

  // Enforce per-mode daily capacity on backend atomically (HIGH-001)
  // Use a transaction to prevent race conditions during concurrent bookings
  const cap = pujaMode === 'ONLINE' ? cfg.onlineCapacity : cfg.offlineCapacity;

  // Atomic capacity check using findOneAndUpdate with a capacity counter document
  // Alternative: Use a MongoDB transaction for strong consistency
  const session = await mongoose.startSession();
  let activeCount = 0;
  try {
    await session.withTransaction(async () => {
      activeCount = await Booking.countDocuments({
        pujaId: puja._id,
        pujaMode,
        preferredDate,
        status: { $nin: ['CANCELLED', 'REJECTED'] },
      }).session(session);

      if (activeCount >= cap) {
        throw conflict(`Daily capacity (${cap}) is full for ${pujaMode} mode on ${preferredDate}.`, 'CAPACITY_FULL');
      }
    });
  } finally {
    await session.endSession();
  }

  const pkg = puja.packages.find((p) => p.id === packageId) || puja.packages[0];
  const basePackagePrice = pkg ? pkg.price : puja.startingPrice;
  const modeBase = pujaMode === 'ONLINE' ? cfg.onlinePrice : cfg.offlinePrice;
  const ratio = puja.startingPrice > 0 ? basePackagePrice / puja.startingPrice : 1;
  const baseAmount = Math.round(modeBase * Math.max(1, ratio));

  const settings = await Setting.findOne({ key: 'platform' });
  const taxRate = settings ? settings.taxRatePercent : 5;
  const arrangementFee = settings ? settings.arrangementFeeInr : 199;
  const taxAmount = Math.round((baseAmount * taxRate) / 100);
  const amount = baseAmount + arrangementFee + taxAmount;

  // Enforce mandatory Online/Offline Puja payment rules server-side
  const paymentPolicy = evaluateBookingPaymentPolicy(pujaMode, paymentMethod);
  if (!paymentPolicy.ok) {
    throw badRequest(paymentPolicy.message, paymentPolicy.code);
  }

  const count = await Booking.countDocuments();
  const bookingId = `UJP-${new Date().getFullYear().toString().slice(-2)}-${String(2001 + count).padStart(4, '0')}`;

  const user = req.auth.account;
  const booking = await Booking.create({
    bookingId,
    userId: user._id,
    userName: `${user.firstName} ${user.lastName}`.trim(),
    pujaId: puja._id,
    pujaSlug: puja.slug,
    pujaName: puja.name,
    packageId: pkg ? pkg.id : packageId,
    packageName: pkg ? pkg.name : 'Standard Package',
    pujaMode,
    pujaModeLabel: pujaMode === 'ONLINE' ? 'Online Puja' : 'Offline Puja',
    preferredDate,
    preferredTime,
    devoteeDetails,
    ...(pujaMode === 'ONLINE'
      ? {
          onlineDetails: {
            streamingPlatform: streamingPlatform || 'Google Meet',
            instructions: cfg.onlineInstructions || '',
            onlineStatus: 'NOT_STARTED',
          },
        }
      : {
          offlineDetails: {
            locationDetails: cfg.offlineLocation || puja.location,
            attendanceStatus: 'EXPECTED',
            physicalInstructions: 'Please arrive 20 minutes prior to the confirmed Muhurat.',
          },
        }),
    status: paymentPolicy.initialBookingStatus,
    baseAmount,
    arrangementFee,
    taxAmount,
    amount,
    paymentStatus: paymentPolicy.initialPaymentStatus,
    paymentMethod: paymentPolicy.paymentMethod,
    timeline: [
      {
        id: `tl-${Date.now()}`,
        status: paymentPolicy.initialBookingStatus,
        actor: `${user.firstName} ${user.lastName}`,
        remark: paymentPolicy.requiresOnlineCheckout
          ? `Booking initiated for ${pujaMode === 'ONLINE' ? 'Online' : 'Offline'} Puja. Awaiting verified Cashfree payment.`
          : 'Offline Puja booking submitted with Cash payment due.',
      },
    ],
  });

  // For Offline Puja + Cash payment, create the authoritative Payment Due ledger record immediately
  let cashPaymentRecord = null;
  if (!paymentPolicy.requiresOnlineCheckout) {
    cashPaymentRecord = await Payment.create({
      booking: booking._id,
      bookingCode: booking.bookingId,
      user: user._id,
      pujaMode: 'OFFLINE',
      gateway: 'cash',
      orderId: `CASH_${booking.bookingId}`,
      transactionReference: `CASH-${booking.bookingId}`,
      amount,
      currency: 'INR',
      paymentMethod: 'CASH',
      status: 'PAYMENT_DUE',
      gatewayEnvironment: 'OFFLINE',
      gatewayStatus: 'PAYMENT_DUE',
    });
    booking.latestOrderId = cashPaymentRecord.orderId;
    booking.latestPaymentRef = cashPaymentRecord.transactionReference;
    await booking.save();
  }

  await onPujaBookingCreated({
    booking,
    userAccount: user,
    userEmail: devoteeDetails.email || user.email,
  });

  res.status(201).json({
    success: true,
    data: {
      ...sanitizeBookingForRole(booking, 'USER'),
      requiresOnlineCheckout: paymentPolicy.requiresOnlineCheckout,
      paymentRecordId: cashPaymentRecord ? cashPaymentRecord._id.toString() : null,
    },
  });
});

export const getMyBookings = asyncHandler(async (req, res) => {
  const bookings = await Booking.find({ userId: req.auth.id })
    .populate('assignedPanditId', 'name avatarUrl specialization languages mobile experienceYears')
    .sort({ createdAt: -1 });
  res.json({ success: true, data: bookings.map((b) => sanitizeBookingForRole(b, 'USER')) });
});

export const getBookingDetails = asyncHandler(async (req, res) => {
  const param = req.params.id;
  const query = /^[0-9a-fA-F]{24}$/.test(param) ? { _id: param } : { bookingId: param };
  const booking =
    req.auth.role === 'ADMIN'
      ? await Booking.findOne(query).select('+internalNotes').populate('assignedPanditId', 'name avatarUrl specialization languages mobile experienceYears')
      : await Booking.findOne(query).populate('assignedPanditId', 'name avatarUrl specialization languages mobile experienceYears');

  if (!booking) throw notFound('Booking not found.');
  if (req.auth.role === 'USER' && booking.userId.toString() !== req.auth.id) {
    throw forbidden('You are not authorized to view this booking.');
  }

  res.json({ success: true, data: sanitizeBookingForRole(booking, req.auth.role) });
});

export const cancelMyBooking = asyncHandler(async (req, res) => {
  const param = req.params.id;
  const query = /^[0-9a-fA-F]{24}$/.test(param) ? { _id: param } : { bookingId: param };
  const booking = await Booking.findOne(query);
  if (!booking) throw notFound('Booking not found.');
  if (booking.userId.toString() !== req.auth.id) {
    throw forbidden('You can only cancel your own bookings.');
  }
  if (['COMPLETED', 'CANCELLED', 'REJECTED'].includes(booking.status)) {
    throw badRequest(`Cannot cancel a booking that is already ${booking.status}.`);
  }

  const reason = String(req.body.reason || 'Cancelled by devotee.').trim();
  booking.status = 'CANCELLED';
  booking.timeline.push({
    id: `tl-${Date.now()}`,
    status: 'CANCELLED',
    actor: req.auth.account.firstName,
    remark: reason,
  });
  await booking.save();

  res.json({ success: true, data: sanitizeBookingForRole(booking, 'USER') });
});

// ── Admin Booking Management ──────────────────────────────────────────────────
export const listAllBookingsAdmin = asyncHandler(async (req, res) => {
  const { status, mode, search = '' } = req.query;
  const filter = {};
  if (status && status !== 'ALL') filter.status = status;
  if (mode === 'ONLINE' || mode === 'OFFLINE') filter.pujaMode = mode;
  if (String(search).trim()) {
    const safe = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = new RegExp(safe, 'i');
    filter.$or = [{ bookingId: rx }, { userName: rx }, { pujaName: rx }];
  }

  const bookings = await Booking.find(filter)
    .select('+internalNotes')
    .populate('assignedPanditId', 'name avatarUrl specialization languages mobile experienceYears')
    .sort({ createdAt: -1 });
  res.json({ success: true, data: bookings.map((b) => sanitizeBookingForRole(b, 'ADMIN')) });
});

export const updateBookingAdmin = asyncHandler(async (req, res) => {
  const param = req.params.id;
  const query = /^[0-9a-fA-F]{24}$/.test(param) ? { _id: param } : { bookingId: param };
  const booking = await Booking.findOne(query).select('+internalNotes');
  if (!booking) throw notFound('Booking not found.');

  const {
    status,
    assignedPanditId,
    confirmedDate,
    confirmedTime,
    paymentStatus,
    customerRemarks,
    internalNotes,
    timelineRemark,
    onlineDetails,
    offlineDetails,
  } = req.body;

  const targetPanditId = assignedPanditId !== undefined ? assignedPanditId : booking.assignedPanditId;
  const targetDate = confirmedDate !== undefined ? confirmedDate : booking.confirmedDate;
  const targetTime = confirmedTime !== undefined ? confirmedTime : booking.confirmedTime;

  if (targetPanditId && targetDate && targetTime) {
    const conflictBooking = await Booking.findOne({
      _id: { $ne: booking._id },
      assignedPanditId: targetPanditId,
      confirmedDate: targetDate,
      confirmedTime: targetTime,
      status: { $nin: ['CANCELLED', 'REJECTED', 'COMPLETED'] },
    });
    if (conflictBooking) {
      throw conflict(`Pandit is already assigned to booking ${conflictBooking.bookingId} at ${targetDate} ${targetTime}.`);
    }
  }

  // Block confirming an Online Puja booking before verified Cashfree payment
  if (
    status &&
    booking.pujaMode === 'ONLINE' &&
    BOOKING_CONFIRMED_OR_LATER.includes(status) &&
    booking.paymentStatus !== 'PAID'
  ) {
    throw badRequest(
      'Online Puja bookings cannot be confirmed until Cashfree payment is verified as PAID.',
      'PAYMENT_REQUIRED_FOR_ONLINE_PUJA'
    );
  }

  // Block manually marking an online Cashfree payment as PAID
  if (paymentStatus === 'PAID' && booking.paymentStatus !== 'PAID') {
    if (!isCashPaymentMethod(booking.paymentMethod) || booking.pujaMode === 'ONLINE') {
      throw badRequest(
        'Online Cashfree payments cannot be manually marked as PAID. Verify status directly with Cashfree.',
        'ONLINE_PAYMENT_MANUAL_OVERRIDE_FORBIDDEN'
      );
    }
  }

  const oldBookingStatus = booking.status;
  const oldPaymentStatus = booking.paymentStatus;
  if (status) booking.status = status;
  if (assignedPanditId !== undefined) booking.assignedPanditId = assignedPanditId || null;
  if (confirmedDate !== undefined) booking.confirmedDate = confirmedDate;
  if (confirmedTime !== undefined) booking.confirmedTime = confirmedTime;
  if (paymentStatus && ['PENDING', 'PAID', 'FAILED', 'CANCELLED', 'REFUNDED', 'PAYMENT_DUE'].includes(paymentStatus)) {
    booking.paymentStatus = paymentStatus;
  }
  if (customerRemarks !== undefined) booking.customerRemarks = String(customerRemarks);
  if (internalNotes !== undefined) booking.internalNotes = String(internalNotes);

  if (onlineDetails && booking.pujaMode === 'ONLINE') {
    if (onlineDetails.meetingLink && !isSafeHttpsUrl(onlineDetails.meetingLink)) {
      throw badRequest('Meeting link must use a valid https:// URL.');
    }
    booking.onlineDetails = {
      ...booking.onlineDetails?.toObject?.(),
      ...onlineDetails,
    };
  }

  if (offlineDetails && booking.pujaMode === 'OFFLINE') {
    booking.offlineDetails = {
      ...booking.offlineDetails?.toObject?.(),
      ...offlineDetails,
    };
  }

  booking.timeline.push({
    id: `tl-${Date.now()}`,
    status: booking.status,
    actor: req.auth.account.fullName || 'Admin',
    remark: timelineRemark || `Updated booking status to ${booking.status}.`,
  });

  await booking.save();

  await onPujaBookingStatusChanged({
    booking,
    oldStatus: oldBookingStatus,
    newStatus: booking.status,
    note: timelineRemark || `Updated booking status to ${booking.status}.`,
    adminName: req.auth.account.fullName || 'Admin',
  });

  // Notify on manual payment status change to PAID
  if (paymentStatus === 'PAID' && oldPaymentStatus !== 'PAID') {
    await onPaymentVerified({ booking, payment: booking.toJSON() });
  }

  res.json({ success: true, data: sanitizeBookingForRole(booking, 'ADMIN') });
});
