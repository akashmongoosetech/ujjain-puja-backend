import { Booking } from '../models/Booking.js';
import { Payment } from '../models/Payment.js';
import { env } from '../config/env.js';
import {
  createCashfreeOrder,
  extractSafePaymentMetadata,
  fetchCashfreeOrder,
  fetchCashfreeOrderPayments,
  generateCashfreeOrderId,
  getCashfreeCheckoutMode,
  isCashfreeConfigured,
  resolvePaymentOutcomeFromCashfree,
  verifyCashfreeWebhookSignature,
} from '../services/paymentService.js';
import {
  onPaymentVerified,
  onPaymentFailed,
} from '../services/notificationService.js';
import {
  amountsMatch,
  canAdminMarkCashReceived,
  canRetryPaymentForBooking,
  isCashPaymentMethod,
  isValidReturnOrigin,
} from '../services/paymentRules.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function resolveBookingLookup(rawId) {
  return /^[0-9a-fA-F]{24}$/.test(String(rawId))
    ? { _id: rawId }
    : { bookingId: String(rawId) };
}

function resolvePaymentLookup(rawId) {
  if (/^[0-9a-fA-F]{24}$/.test(String(rawId))) {
    return { _id: rawId };
  }
  return { $or: [{ orderId: String(rawId) }, { transactionReference: String(rawId) }] };
}

function buildReturnUrl(requestedReturnUrl, orderId) {
  const defaultReturn = `${env.frontendUrl.replace(/\/$/, '')}/book-puja?payment_order_id=${encodeURIComponent(orderId)}`;
  if (!requestedReturnUrl) return defaultReturn;
  if (!isValidReturnOrigin(requestedReturnUrl, env.allowedOrigins)) return defaultReturn;
  try {
    const parsed = new URL(requestedReturnUrl);
    parsed.searchParams.set('payment_order_id', orderId);
    return parsed.toString();
  } catch {
    return defaultReturn;
  }
}

/**
 * Idempotently applies a verified Cashfree outcome to both Payment and Booking.
 * Never confirms an Online Puja booking unless paymentStatus === 'PAID'.
 */
async function applyVerifiedOutcome({ payment, booking, outcome, cfOrder, sourceLabel = 'Cashfree Verification' }) {
  const now = new Date();
  const cfPayment = outcome.cfPayment || null;
  const safeMeta = extractSafePaymentMetadata(cfPayment || {}, cfOrder || {});

  if (outcome.status === 'PAID') {
    // Check if another payment record for the same booking is already PAID (prevent duplicate success)
    const alreadyPaidOther = await Payment.findOne({
      booking: booking._id,
      status: 'PAID',
      _id: { $ne: payment._id },
    });
    if (alreadyPaidOther) {
      payment.status = 'CANCELLED';
      payment.failureReason = `Duplicate attempt ignored; booking already paid via ${alreadyPaidOther.orderId}.`;
      payment.lastReconciledAt = now;
      await payment.save();
      return { payment, booking, changed: false, alreadyPaid: true };
    }

    const wasAlreadyPaid = payment.status === 'PAID';
    payment.status = 'PAID';
    payment.cfOrderId = String(cfOrder?.cf_order_id || payment.cfOrderId || '');
    if (cfPayment?.cf_payment_id) {
      payment.cfPaymentId = String(cfPayment.cf_payment_id);
      payment.transactionReference = String(cfPayment.cf_payment_id);
    } else if (!payment.transactionReference) {
      payment.transactionReference = payment.orderId;
    }
    payment.bankReference = String(cfPayment?.bank_reference || payment.bankReference || '');
    payment.paymentChannel = safeMeta.paymentChannelSummary || payment.paymentChannel || '';
    payment.gatewayStatus = String(cfOrder?.order_status || 'PAID');
    payment.safeMetadata = safeMeta;
    payment.failureReason = '';
    payment.paidAt = payment.paidAt || now;
    payment.verifiedAt = now;
    payment.lastReconciledAt = now;
    if (sourceLabel.toLowerCase().includes('webhook')) {
      payment.webhookVerified = true;
    }
    await payment.save();

    // Only transition PENDING_PAYMENT / PENDING booking -> CONFIRMED on verified PAID
    const updateSet = {
      paymentStatus: 'PAID',
      paymentMethod: 'CASHFREE',
      latestOrderId: payment.orderId,
      latestPaymentRef: payment.transactionReference || payment.orderId,
      paymentVerifiedAt: payment.verifiedAt,
    };

    const canConfirm = ['PENDING_PAYMENT', 'PENDING', 'UNDER_REVIEW'].includes(booking.status);
    if (canConfirm) {
      updateSet.status = 'CONFIRMED';
    }

    if (!wasAlreadyPaid || booking.paymentStatus !== 'PAID' || canConfirm) {
      const updatedBooking = await Booking.findOneAndUpdate(
        { _id: booking._id },
        {
          $set: updateSet,
          $push: {
            timeline: {
              id: `tl-${Date.now()}`,
              status: canConfirm ? 'CONFIRMED' : booking.status,
              actor: sourceLabel,
              remark: `Verified Cashfree payment (Order: ${payment.orderId}, Ref: ${payment.transactionReference || payment.orderId}).${canConfirm ? ' Booking confirmed.' : ''}`,
            },
          },
        },
        { new: true }
      );

      if (!wasAlreadyPaid) {
        await onPaymentVerified({ booking: updatedBooking || booking, payment });
      }

      return { payment, booking: updatedBooking || booking, changed: true, alreadyPaid: wasAlreadyPaid };
    }

    return { payment, booking, changed: false, alreadyPaid: true };
  }

  // Never downgrade an already PAID record or booking on stale/out-of-order events
  if (payment.status === 'PAID' || booking.paymentStatus === 'PAID') {
    payment.lastReconciledAt = now;
    await payment.save();
    return { payment, booking, changed: false, alreadyPaid: true };
  }

  payment.cfOrderId = String(cfOrder?.cf_order_id || payment.cfOrderId || '');
  if (cfPayment?.cf_payment_id) {
    payment.cfPaymentId = String(cfPayment.cf_payment_id);
    if (!payment.transactionReference) {
      payment.transactionReference = String(cfPayment.cf_payment_id);
    }
  }
  payment.bankReference = String(cfPayment?.bank_reference || payment.bankReference || '');
  payment.paymentChannel = safeMeta.paymentChannelSummary || payment.paymentChannel || '';
  payment.gatewayStatus = String(cfOrder?.order_status || cfPayment?.payment_status || outcome.status);
  payment.safeMetadata = safeMeta;
  payment.failureReason = outcome.reason || '';
  payment.lastReconciledAt = now;
  if (sourceLabel.toLowerCase().includes('webhook')) {
    payment.webhookVerified = true;
  }
  payment.status = outcome.status; // PENDING | FAILED | CANCELLED
  await payment.save();

  // Send payment-failed email for FAILED/CANCELLED outcomes
  if (outcome.status === 'FAILED' || outcome.status === 'CANCELLED') {
    await onPaymentFailed({ booking, payment, reason: outcome.reason || '' }).catch(() => {});
  }

  // Keep booking unconfirmed (never CONFIRMED) when payment is not PAID
  const bookingUpdate = {
    paymentStatus: outcome.status,
    latestOrderId: payment.orderId,
    latestPaymentRef: payment.transactionReference || payment.orderId,
  };
  if (booking.status === 'PENDING' || booking.status === 'UNDER_REVIEW') {
    bookingUpdate.status = 'PENDING_PAYMENT';
  }
  const updatedBooking = await Booking.findByIdAndUpdate(
    booking._id,
    { $set: bookingUpdate },
    { new: true }
  );

  return { payment, booking: updatedBooking || booking, changed: true, alreadyPaid: false };
}

/**
 * Helper to create a fresh Cashfree order OR reuse an existing ACTIVE Cashfree order
 * for the exact same booking (prevents duplicate bookings and duplicate orders).
 */
async function createOrReuseOrderForBooking({ booking, user, requestedReturnUrl, forceNewOrder = false }) {
  if (!isCashfreeConfigured()) {
    throw badRequest(
      'Cashfree payment gateway credentials (CASHFREE_APP_ID / CASHFREE_SECRET_KEY) are not configured on the server.',
      'PAYMENT_GATEWAY_NOT_CONFIGURED'
    );
  }

  // Reuse most recent PENDING Cashfree order if still ACTIVE on Cashfree
  if (!forceNewOrder) {
    const existingPending = await Payment.findOne({
      booking: booking._id,
      gateway: 'cashfree',
      status: 'PENDING',
    })
      .select('+paymentSessionId')
      .sort({ createdAt: -1 });

    if (existingPending && existingPending.paymentSessionId) {
      try {
        const cfOrder = await fetchCashfreeOrder(existingPending.orderId);
        if (String(cfOrder?.order_status || '').toUpperCase() === 'ACTIVE' && amountsMatch(existingPending.amount, booking.amount)) {
          return { payment: existingPending, reused: true, paymentSessionId: existingPending.paymentSessionId };
        }
        if (String(cfOrder?.order_status || '').toUpperCase() === 'PAID') {
          const cfPayments = await fetchCashfreeOrderPayments(existingPending.orderId);
          const outcome = resolvePaymentOutcomeFromCashfree({
            expectedAmount: existingPending.amount,
            expectedCurrency: existingPending.currency,
            cfOrder,
            cfPayments,
          });
          await applyVerifiedOutcome({
            payment: existingPending,
            booking,
            outcome,
            cfOrder,
            sourceLabel: 'Cashfree Reconciliation',
          });
          if (outcome.status === 'PAID') {
            throw conflict('This booking has already been paid and confirmed.', 'ALREADY_PAID');
          }
        }
      } catch (err) {
        if (err?.code === 'ALREADY_PAID') throw err;
        // Order expired/unusable — proceed to create a new attempt below
      }
    }
  }

  // Count prior attempts so each retry gets a unique order_id linked to the same booking
  const previousCount = await Payment.countDocuments({ booking: booking._id, gateway: 'cashfree' });
  const attemptNumber = previousCount + 1;
  const orderId = generateCashfreeOrderId(booking.bookingId, attemptNumber);
  const returnUrl = buildReturnUrl(requestedReturnUrl, orderId);
  const notifyUrl = `${env.backendUrl}/api/v1/payments/webhook`;

  const cfOrder = await createCashfreeOrder({
    orderId,
    amount: booking.amount,
    currency: 'INR',
    customer: {
      id: user._id.toString(),
      name: booking.devoteeDetails?.fullName || `${user.firstName} ${user.lastName}`.trim(),
      email: booking.devoteeDetails?.email || user.email,
      phone: booking.devoteeDetails?.mobile || user.mobile,
    },
    bookingCode: booking.bookingId,
    pujaMode: booking.pujaMode,
    returnUrl,
    notifyUrl,
  });

  const payment = await Payment.create({
    booking: booking._id,
    bookingCode: booking.bookingId,
    user: booking.userId,
    pujaMode: booking.pujaMode,
    gateway: 'cashfree',
    orderId,
    cfOrderId: String(cfOrder.cf_order_id || ''),
    paymentSessionId: String(cfOrder.payment_session_id),
    amount: booking.amount,
    currency: cfOrder.order_currency || 'INR',
    paymentMethod: 'CASHFREE',
    status: 'PENDING',
    attemptNumber,
    gatewayEnvironment: env.cashfreeEnvironment,
    gatewayStatus: String(cfOrder.order_status || 'ACTIVE'),
    safeMetadata: {
      cfOrderId: cfOrder.cf_order_id ? String(cfOrder.cf_order_id) : undefined,
      orderStatus: cfOrder.order_status ? String(cfOrder.order_status) : 'ACTIVE',
    },
  });

  await Booking.findByIdAndUpdate(booking._id, {
    $set: {
      latestOrderId: orderId,
      paymentMethod: 'CASHFREE',
      paymentStatus: 'PENDING',
      ...(booking.status === 'PENDING' ? { status: 'PENDING_PAYMENT' } : {}),
    },
  });

  return { payment, reused: false, paymentSessionId: cfOrder.payment_session_id };
}

export const getPaymentConfig = asyncHandler(async (_req, res) => {
  res.json({
    success: true,
    data: {
      provider: 'cashfree',
      configured: isCashfreeConfigured(),
      environment: env.cashfreeEnvironment,
      checkoutMode: getCashfreeCheckoutMode(),
    },
  });
});

export const createPaymentOrder = asyncHandler(async (req, res) => {
  const { bookingId, returnUrl } = req.body;
  const booking = await Booking.findOne(resolveBookingLookup(bookingId));
  if (!booking) throw notFound('Booking not found.');

  if (booking.userId.toString() !== req.auth.id) {
    throw forbidden('You can only pay for your own booking.');
  }

  const retryCheck = canRetryPaymentForBooking(booking);
  if (!retryCheck.ok) {
    throw badRequest(retryCheck.message, retryCheck.code);
  }

  // Strictly enforce trusted database amount (never trust client-supplied amount)
  const { payment, reused, paymentSessionId } = await createOrReuseOrderForBooking({
    booking,
    user: req.auth.account,
    requestedReturnUrl: returnUrl,
    forceNewOrder: false,
  });

  res.status(reused ? 200 : 201).json({
    success: true,
    data: {
      paymentRecordId: payment._id.toString(),
      orderId: payment.orderId,
      cfOrderId: payment.cfOrderId,
      paymentSessionId,
      checkoutMode: getCashfreeCheckoutMode(),
      environment: env.cashfreeEnvironment,
      amount: payment.amount,
      currency: payment.currency,
      bookingId: booking.bookingId,
      pujaMode: booking.pujaMode,
      reused,
    },
  });
});

export const verifyPaymentByOrderId = asyncHandler(async (req, res) => {
  const orderId = req.params.orderId || req.body?.orderId;
  if (!orderId) throw badRequest('Order ID is required.');

  const payment = await Payment.findOne({ orderId });
  if (!payment) throw notFound('Payment order record not found.');

  if (req.auth.role === 'USER' && payment.user.toString() !== req.auth.id) {
    throw forbidden('You are not authorized to verify this payment.');
  }

  const booking = await Booking.findById(payment.booking);
  if (!booking) throw notFound('Associated booking not found.');

  if (payment.gateway !== 'cashfree') {
    return res.json({
      success: true,
      data: {
        payment: payment.toJSON(),
        booking: {
          bookingId: booking.bookingId,
          status: booking.status,
          paymentStatus: booking.paymentStatus,
          paymentMethod: booking.paymentMethod,
          pujaMode: booking.pujaMode,
          amount: booking.amount,
        },
        verified: payment.status === 'PAID',
      },
    });
  }

  // Always verify directly against Cashfree backend APIs (never trust frontend flags)
  const [cfOrder, cfPayments] = await Promise.all([
    fetchCashfreeOrder(payment.orderId),
    fetchCashfreeOrderPayments(payment.orderId),
  ]);

  const outcome = resolvePaymentOutcomeFromCashfree({
    expectedAmount: booking.amount,
    expectedCurrency: payment.currency || 'INR',
    cfOrder,
    cfPayments,
  });

  const updated = await applyVerifiedOutcome({
    payment,
    booking,
    outcome,
    cfOrder,
    sourceLabel: 'Cashfree API Verification',
  });

  const safeBooking = updated.booking.toJSON();
  if (req.auth.role !== 'ADMIN') {
    delete safeBooking.internalNotes;
    if (
      safeBooking.onlineDetails &&
      !['CONFIRMED', 'PANDIT_ASSIGNED', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED'].includes(safeBooking.status)
    ) {
      delete safeBooking.onlineDetails.meetingLink;
    }
  }

  res.json({
    success: true,
    data: {
      payment: updated.payment.toJSON(),
      booking: safeBooking,
      verified: updated.payment.status === 'PAID',
      outcomeStatus: updated.payment.status,
      amountMismatch: outcome.amountMismatch,
      failureReason: updated.payment.failureReason,
    },
  });
});

export const handlePaymentWebhook = asyncHandler(async (req, res) => {
  const timestampHeader = req.headers['x-webhook-timestamp'];
  const signatureHeader = req.headers['x-webhook-signature'];
  const rawBody = req.rawBody;

  if (!rawBody) {
    throw badRequest('Raw webhook body missing for signature verification.', 'MISSING_RAW_BODY');
  }

  const verification = verifyCashfreeWebhookSignature({
    rawBody,
    timestampHeader,
    signatureHeader,
  });

  if (!verification.valid) {
    throw badRequest(
      `Invalid Cashfree webhook signature (${verification.reason}).`,
      'WEBHOOK_SIGNATURE_INVALID'
    );
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    throw badRequest('Invalid webhook JSON payload.', 'WEBHOOK_INVALID_JSON');
  }

  const eventType = String(payload?.type || 'UNKNOWN');
  const orderData = payload?.data?.order || {};
  const paymentData = payload?.data?.payment || {};
  const orderId = String(orderData?.order_id || '');
  const cfPaymentId = String(paymentData?.cf_payment_id || '');
  const eventTime = String(payload?.event_time || timestampHeader || '');

  if (!orderId) {
    return res.status(200).json({ received: true, ignored: 'NO_ORDER_ID' });
  }

  const payment = await Payment.findOne({ orderId }).select('+webhookEvents');
  if (!payment) {
    return res.status(200).json({ received: true, ignored: 'ORDER_NOT_FOUND' });
  }

  const eventKey = `${eventType}:${orderId}:${cfPaymentId || eventTime}`;
  const isDuplicate = (payment.webhookEvents || []).some((e) => e.eventKey === eventKey);
  if (isDuplicate) {
    return res.status(200).json({ received: true, duplicate: true });
  }

  const booking = await Booking.findById(payment.booking);
  if (!booking) {
    return res.status(200).json({ received: true, ignored: 'BOOKING_NOT_FOUND' });
  }

  // Record verified webhook receipt atomically before updating state
  payment.webhookEvents.push({
    eventKey,
    eventType,
    signatureVerified: true,
    receivedAt: new Date(),
    eventTime,
    statusObserved: String(paymentData?.payment_status || eventType),
  });
  payment.webhookVerified = true;

  // Prefer authoritative re-check with Cashfree API if configured
  let cfOrder = orderData;
  let cfPayments = paymentData?.cf_payment_id ? [paymentData] : [];
  if (isCashfreeConfigured()) {
    try {
      const [liveOrder, livePayments] = await Promise.all([
        fetchCashfreeOrder(orderId),
        fetchCashfreeOrderPayments(orderId),
      ]);
      cfOrder = liveOrder;
      cfPayments = livePayments;
    } catch {
      // Fallback safely to signature-verified webhook body while still checking amount
    }
  }

  let outcome;
  if (eventType === 'PAYMENT_SUCCESS_WEBHOOK' || String(cfOrder?.order_status || '').toUpperCase() === 'PAID') {
    outcome = resolvePaymentOutcomeFromCashfree({
      expectedAmount: booking.amount,
      expectedCurrency: payment.currency || 'INR',
      cfOrder: { ...cfOrder, order_status: cfOrder.order_status || 'PAID' },
      cfPayments,
    });
  } else if (eventType === 'PAYMENT_USER_DROPPED_WEBHOOK') {
    outcome = {
      status: 'CANCELLED',
      reason: paymentData?.payment_message || 'User dropped off during Cashfree checkout.',
      cfPayment: paymentData,
      amountMismatch: false,
    };
  } else if (eventType === 'PAYMENT_FAILED_WEBHOOK') {
    outcome = {
      status: 'FAILED',
      reason: paymentData?.payment_message || 'Payment failed at Cashfree.',
      cfPayment: paymentData,
      amountMismatch: false,
    };
  } else {
    outcome = resolvePaymentOutcomeFromCashfree({
      expectedAmount: booking.amount,
      expectedCurrency: payment.currency || 'INR',
      cfOrder,
      cfPayments,
    });
  }

  await applyVerifiedOutcome({
    payment,
    booking,
    outcome,
    cfOrder,
    sourceLabel: `Cashfree Webhook (${eventType})`,
  });

  res.status(200).json({ received: true, processed: true, status: payment.status });
});

export const getPaymentById = asyncHandler(async (req, res) => {
  const payment = await Payment.findOne(resolvePaymentLookup(req.params.paymentId)).populate(
    'booking',
    'bookingId pujaName packageName pujaMode preferredDate preferredTime status paymentStatus amount'
  );
  if (!payment) throw notFound('Payment record not found.');

  if (req.auth.role === 'USER' && payment.user.toString() !== req.auth.id) {
    throw forbidden('You are not authorized to view this payment record.');
  }

  res.json({ success: true, data: payment.toJSON() });
});

export const getPaymentsForBooking = asyncHandler(async (req, res) => {
  const booking = await Booking.findOne(resolveBookingLookup(req.params.bookingId));
  if (!booking) throw notFound('Booking not found.');

  if (req.auth.role === 'USER' && booking.userId.toString() !== req.auth.id) {
    throw forbidden('You are not authorized to view payment history for this booking.');
  }

  const payments = await Payment.find({ booking: booking._id }).sort({ createdAt: -1 });
  res.json({ success: true, data: payments.map((p) => p.toJSON()) });
});

export const retryPayment = asyncHandler(async (req, res) => {
  const paymentRecord = await Payment.findOne(resolvePaymentLookup(req.params.paymentId));
  if (!paymentRecord) throw notFound('Payment record not found.');

  if (paymentRecord.user.toString() !== req.auth.id) {
    throw forbidden('You can only retry payment for your own booking.');
  }

  const booking = await Booking.findById(paymentRecord.booking);
  if (!booking) throw notFound('Associated booking not found.');

  const retryCheck = canRetryPaymentForBooking(booking);
  if (!retryCheck.ok) {
    throw badRequest(retryCheck.message, retryCheck.code);
  }

  // Always create/reuse order on the EXISTING booking (never duplicate the booking)
  const { payment, reused, paymentSessionId } = await createOrReuseOrderForBooking({
    booking,
    user: req.auth.account,
    requestedReturnUrl: req.body?.returnUrl,
    forceNewOrder: paymentRecord.status === 'FAILED' || paymentRecord.status === 'CANCELLED',
  });

  res.status(reused ? 200 : 201).json({
    success: true,
    data: {
      paymentRecordId: payment._id.toString(),
      orderId: payment.orderId,
      cfOrderId: payment.cfOrderId,
      paymentSessionId,
      checkoutMode: getCashfreeCheckoutMode(),
      environment: env.cashfreeEnvironment,
      amount: payment.amount,
      currency: payment.currency,
      bookingId: booking.bookingId,
      pujaMode: booking.pujaMode,
      reused,
    },
  });
});

export const listPaymentsAdmin = asyncHandler(async (req, res) => {
  const { status, method, gateway, pujaMode, search = '' } = req.query;
  const filter = {};

  if (status && status !== 'ALL') filter.status = String(status).toUpperCase();
  if (method && method !== 'ALL') filter.paymentMethod = String(method).toUpperCase();
  if (gateway && gateway !== 'ALL') filter.gateway = String(gateway).toLowerCase();
  if (pujaMode === 'ONLINE' || pujaMode === 'OFFLINE') filter.pujaMode = pujaMode;

  const payments = await Payment.find(filter)
    .populate('user', 'firstName lastName email mobile')
    .populate('booking', 'bookingId pujaName packageName pujaMode preferredDate preferredTime status paymentStatus amount')
    .sort({ createdAt: -1 })
    .limit(500);

  const q = String(search || '').trim().toLowerCase();
  const filtered = q
    ? payments.filter((p) => {
        const userName = p.user ? `${p.user.firstName || ''} ${p.user.lastName || ''}`.trim().toLowerCase() : '';
        return (
          p.bookingCode.toLowerCase().includes(q) ||
          p.orderId.toLowerCase().includes(q) ||
          (p.transactionReference || '').toLowerCase().includes(q) ||
          (p.cfPaymentId || '').toLowerCase().includes(q) ||
          userName.includes(q)
        );
      })
    : payments;

  const summary = {
    totalPaid: 0,
    pendingOnline: 0,
    pendingCash: 0,
    failedCount: 0,
    refundedTotal: 0,
  };
  for (const p of payments) {
    if (p.status === 'PAID') summary.totalPaid += p.amount;
    else if (p.status === 'PAYMENT_DUE' || (p.status === 'PENDING' && isCashPaymentMethod(p.paymentMethod))) {
      summary.pendingCash += p.amount;
    } else if (p.status === 'PENDING') {
      summary.pendingOnline += p.amount;
    } else if (p.status === 'FAILED' || p.status === 'CANCELLED') {
      summary.failedCount += 1;
    } else if (p.status === 'REFUNDED') {
      summary.refundedTotal += p.amount;
    }
  }

  res.json({
    success: true,
    data: filtered.map((p) => p.toJSON()),
    summary,
  });
});

export const markCashPaymentReceived = asyncHandler(async (req, res) => {
  const payment = await Payment.findOne(resolvePaymentLookup(req.params.paymentId));
  if (!payment) throw notFound('Payment record not found.');

  const booking = await Booking.findById(payment.booking);
  const check = canAdminMarkCashReceived(payment, booking);
  if (!check.ok) {
    throw badRequest(check.message, check.code);
  }

  const now = new Date();
  const adminName = req.auth.account.fullName || req.auth.account.username || 'Admin';
  const note = String(req.body?.note || '').trim().slice(0, 400);

  payment.status = 'PAID';
  payment.paidAt = now;
  payment.verifiedAt = now;
  payment.cashReceivedBy = req.auth.account._id;
  payment.cashReceivedByName = adminName;
  payment.cashReceivedAt = now;
  payment.cashReceiptNote = note;
  payment.transactionReference = payment.transactionReference || `CASH-${payment.bookingCode}`;
  await payment.save();

  if (booking) {
    booking.paymentStatus = 'PAID';
    booking.paymentVerifiedAt = now;
    booking.latestPaymentRef = payment.transactionReference;
    booking.timeline.push({
      id: `tl-${Date.now()}`,
      status: booking.status,
      actor: adminName,
      remark: `Cash payment of ₹${payment.amount} marked as received by ${adminName}.${note ? ` Note: ${note}` : ''}`,
    });
    await booking.save();

    await onPaymentVerified({ booking, payment }).catch(() => {});
  }

  res.json({
    success: true,
    data: payment.toJSON(),
  });
});
