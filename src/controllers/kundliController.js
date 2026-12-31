import { KundliRequest } from '../models/KundliRequest.js';
import {
  DEFAULT_KUNDLI_SETTINGS,
  KundliServiceSetting,
  getOrCreateKundliSettings,
} from '../models/KundliServiceSetting.js';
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
import { amountsMatch, isValidReturnOrigin } from '../services/paymentRules.js';
import { emitContentChange } from '../services/seoAutomationService.js';
import {
  canRetryKundliPayment,
  canTransitionKundliStatus,
  formatUserSafeKundliRequest,
  generateKundliRequestCode,
  sanitizePlainText,
  validateBirthDate,
  validateBirthTime12Hour,
  validateDeliveryUrl,
} from '../services/kundliRules.js';
import {
  sendKundliStatusUpdateEmail,
} from '../services/emailService.js';
import {
  onKundliRequestCreated,
  onKundliRequestStatusChanged,
  onKundliPaymentVerified,
  onKundliPaymentFailed,
} from '../services/notificationService.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function resolveKundliLookup(rawId) {
  const val = String(rawId || '').trim();
  return /^[0-9a-fA-F]{24}$/.test(val)
    ? { _id: val }
    : { requestId: val.toUpperCase() };
}

function buildKundliReturnUrl(requestedReturnUrl, requestCode, orderId) {
  const defaultReturn = `${env.frontendUrl.replace(/\/$/, '')}/kundli-making/payment/${encodeURIComponent(requestCode)}?payment_order_id=${encodeURIComponent(orderId)}`;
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

async function generateUniqueKundliCode() {
  for (let i = 0; i < 6; i += 1) {
    const code = generateKundliRequestCode();
    const exists = await KundliRequest.exists({ requestId: code });
    if (!exists) return code;
  }
  return `KND-${Date.now().toString(36).toUpperCase()}`;
}

/**
 * Idempotently applies a verified Cashfree outcome to a KundliRequest.
 * Never marks PAID or transitions PENDING_PAYMENT -> NEW without authoritative verification.
 */
async function applyVerifiedKundliOutcome({
  requestDoc,
  orderId,
  outcome,
  cfOrder,
  sourceLabel = 'Cashfree Verification',
  userAccount = null,
}) {
  const now = new Date();
  const cfPayment = outcome.cfPayment || null;
  const safeMeta = extractSafePaymentMetadata(cfPayment || {}, cfOrder || {});

  const attemptIndex = requestDoc.paymentAttempts.findIndex((a) => a.orderId === orderId);
  const attempt = attemptIndex >= 0 ? requestDoc.paymentAttempts[attemptIndex] : null;

  if (outcome.status === 'PAID') {
    const wasAlreadyPaid = requestDoc.paymentStatus === 'PAID';

    if (attempt) {
      attempt.status = 'PAID';
      attempt.cfOrderId = String(cfOrder?.cf_order_id || attempt.cfOrderId || '');
      if (cfPayment?.cf_payment_id) attempt.cfPaymentId = String(cfPayment.cf_payment_id);
      attempt.bankReference = String(cfPayment?.bank_reference || attempt.bankReference || '');
      attempt.paymentChannel = safeMeta.paymentChannelSummary || attempt.paymentChannel || '';
      attempt.gatewayStatus = String(cfOrder?.order_status || 'PAID');
      attempt.safeMetadata = safeMeta;
      attempt.failureReason = '';
      attempt.paidAt = attempt.paidAt || now;
      attempt.verifiedAt = now;
    }

    requestDoc.paymentStatus = 'PAID';
    requestDoc.paymentOrderId = orderId;
    requestDoc.cfOrderId = String(cfOrder?.cf_order_id || requestDoc.cfOrderId || '');
    if (cfPayment?.cf_payment_id) {
      requestDoc.cfPaymentId = String(cfPayment.cf_payment_id);
      requestDoc.paymentReference = String(cfPayment.cf_payment_id);
    } else if (!requestDoc.paymentReference) {
      requestDoc.paymentReference = orderId;
    }
    requestDoc.bankReference = String(cfPayment?.bank_reference || requestDoc.bankReference || '');
    requestDoc.paymentChannel = safeMeta.paymentChannelSummary || requestDoc.paymentChannel || '';
    requestDoc.lastFailureReason = '';
    requestDoc.paidAt = requestDoc.paidAt || now;
    requestDoc.paymentVerifiedAt = now;

    if (requestDoc.requestStatus === 'PENDING_PAYMENT') {
      const oldStatus = requestDoc.requestStatus;
      requestDoc.requestStatus = 'NEW';
      requestDoc.statusHistory.push({
        oldStatus,
        newStatus: 'NEW',
        updatedByRole: 'SYSTEM',
        updatedByName: sourceLabel,
        updatedAt: now,
        note: `Verified Cashfree payment (Order: ${orderId}, Ref: ${requestDoc.paymentReference}).`,
      });
    }

    await requestDoc.save();

    if (!wasAlreadyPaid) {
      const payment = {
        orderId: requestDoc.paymentOrderId || orderId,
        cfPaymentId: requestDoc.cfPaymentId || '',
        transactionReference: requestDoc.paymentReference || '',
        paidAt: requestDoc.paidAt,
        amount: requestDoc.amount,
        _id: requestDoc._id,
      };
      await onKundliPaymentVerified({ request: requestDoc, payment });
    }

    return { requestDoc, changed: !wasAlreadyPaid, alreadyPaid: wasAlreadyPaid };
  }

  // Never downgrade an already PAID Kundli request on stale/out-of-order events
  if (requestDoc.paymentStatus === 'PAID') {
    return { requestDoc, changed: false, alreadyPaid: true };
  }

  if (attempt) {
    attempt.status = outcome.status; // PENDING | FAILED | CANCELLED
    attempt.cfOrderId = String(cfOrder?.cf_order_id || attempt.cfOrderId || '');
    if (cfPayment?.cf_payment_id) attempt.cfPaymentId = String(cfPayment.cf_payment_id);
    attempt.bankReference = String(cfPayment?.bank_reference || attempt.bankReference || '');
    attempt.paymentChannel = safeMeta.paymentChannelSummary || attempt.paymentChannel || '';
    attempt.gatewayStatus = String(cfOrder?.order_status || cfPayment?.payment_status || outcome.status);
    attempt.safeMetadata = safeMeta;
    attempt.failureReason = outcome.reason || '';
  }

  requestDoc.paymentStatus = outcome.status;
  requestDoc.lastFailureReason = outcome.reason || '';
  if (cfPayment?.cf_payment_id && !requestDoc.paymentReference) {
    requestDoc.paymentReference = String(cfPayment.cf_payment_id);
  }
  await requestDoc.save();

  // Send payment-failed email for FAILED/CANCELLED outcomes
  if (outcome.status === 'FAILED' || outcome.status === 'CANCELLED') {
    const payment = {
      orderId: requestDoc.paymentOrderId || orderId,
      cfPaymentId: requestDoc.cfPaymentId || '',
      transactionReference: requestDoc.paymentReference || '',
      paidAt: requestDoc.paidAt,
      amount: requestDoc.amount,
      _id: requestDoc._id,
    };
    await onKundliPaymentFailed({
      request: requestDoc,
      payment,
      reason: outcome.reason || '',
    });
  }

  return { requestDoc, changed: true, alreadyPaid: false };
}

/**
 * Reuses an existing ACTIVE Cashfree order or creates a new attempt on the exact same KundliRequest.
 */
async function createOrReuseOrderForKundli({
  requestDoc,
  user,
  requestedReturnUrl,
  forceNewOrder = false,
}) {
  if (!isCashfreeConfigured()) {
    throw badRequest(
      'Cashfree payment gateway credentials (CASHFREE_APP_ID / CASHFREE_SECRET_KEY) are not configured on the server.',
      'PAYMENT_GATEWAY_NOT_CONFIGURED'
    );
  }

  // Ensure paymentSessionId is available when attempting reuse
  if (!forceNewOrder) {
    const withSessions = await KundliRequest.findById(requestDoc._id).select(
      '+paymentAttempts.paymentSessionId'
    );
    const pendingAttempt = [...(withSessions?.paymentAttempts || [])]
      .reverse()
      .find((a) => a.status === 'PENDING' && a.paymentSessionId);

    if (pendingAttempt) {
      try {
        const cfOrder = await fetchCashfreeOrder(pendingAttempt.orderId);
        const orderStatus = String(cfOrder?.order_status || '').toUpperCase();
        if (orderStatus === 'ACTIVE' && amountsMatch(pendingAttempt.amount, requestDoc.amount)) {
          return {
            orderId: pendingAttempt.orderId,
            cfOrderId: pendingAttempt.cfOrderId || String(cfOrder?.cf_order_id || ''),
            paymentSessionId: pendingAttempt.paymentSessionId,
            reused: true,
          };
        }
        if (orderStatus === 'PAID') {
          const cfPayments = await fetchCashfreeOrderPayments(pendingAttempt.orderId);
          const outcome = resolvePaymentOutcomeFromCashfree({
            expectedAmount: requestDoc.amount,
            expectedCurrency: requestDoc.currency || 'INR',
            cfOrder,
            cfPayments,
          });
          await applyVerifiedKundliOutcome({
            requestDoc,
            orderId: pendingAttempt.orderId,
            outcome,
            cfOrder,
            sourceLabel: 'Cashfree Reconciliation',
            userAccount: user,
          });
          if (outcome.status === 'PAID') {
            throw conflict('This Kundli request has already been paid.', 'ALREADY_PAID');
          }
        }
      } catch (err) {
        if (err?.code === 'ALREADY_PAID') throw err;
        // Expired or unusable order — fall through to create a fresh attempt
      }
    }
  }

  const attemptNumber = (requestDoc.paymentAttempts?.length || 0) + 1;
  const orderId = generateCashfreeOrderId(requestDoc.requestId, attemptNumber);
  const returnUrl = buildKundliReturnUrl(requestedReturnUrl, requestDoc.requestId, orderId);
  const notifyUrl = `${env.backendUrl}/api/v1/kundli/payment/webhook`;

  const cfOrder = await createCashfreeOrder({
    orderId,
    amount: requestDoc.amount,
    currency: requestDoc.currency || 'INR',
    customer: {
      id: user._id.toString(),
      name: `${requestDoc.firstName} ${requestDoc.lastName}`.trim(),
      email: user.email,
      phone: user.mobile,
    },
    bookingCode: requestDoc.requestId,
    pujaMode: 'KUNDLI',
    returnUrl,
    notifyUrl,
  });

  requestDoc.paymentAttempts.push({
    orderId,
    cfOrderId: String(cfOrder.cf_order_id || ''),
    paymentSessionId: String(cfOrder.payment_session_id),
    amount: requestDoc.amount,
    currency: cfOrder.order_currency || 'INR',
    status: 'PENDING',
    attemptNumber,
    gatewayStatus: String(cfOrder.order_status || 'ACTIVE'),
    safeMetadata: {
      cfOrderId: cfOrder.cf_order_id ? String(cfOrder.cf_order_id) : undefined,
      orderStatus: cfOrder.order_status ? String(cfOrder.order_status) : 'ACTIVE',
    },
  });
  requestDoc.paymentOrderId = orderId;
  requestDoc.cfOrderId = String(cfOrder.cf_order_id || '');
  requestDoc.paymentStatus = 'PENDING';
  requestDoc.gatewayEnvironment = env.cashfreeEnvironment;
  await requestDoc.save();

  return {
    orderId,
    cfOrderId: String(cfOrder.cf_order_id || ''),
    paymentSessionId: String(cfOrder.payment_session_id),
    reused: false,
  };
}

// =========================================================================
// Public Settings API
// =========================================================================
export const getPublicKundliSettings = asyncHandler(async (_req, res) => {
  const settings = await getOrCreateKundliSettings();
  res.json({
    success: true,
    data: {
      enabled: settings.enabled,
      priceInr: settings.priceInr,
      currency: settings.currency || 'INR',
      heroHeading: settings.heroHeading,
      heroSubheading: settings.heroSubheading,
      heroDescription: settings.heroDescription,
      ctaText: settings.ctaText,
      expectedDeliveryMessage: settings.expectedDeliveryMessage,
      supportPhone: settings.supportPhone,
      supportEmail: settings.supportEmail,
      serviceDescription: settings.serviceDescription,
      paymentGatewayConfigured: isCashfreeConfigured(),
    },
  });
});

// =========================================================================
// Authenticated User APIs
// =========================================================================
export const createKundliRequest = asyncHandler(async (req, res) => {
  const settings = await getOrCreateKundliSettings();
  if (!settings.enabled) {
    throw badRequest(
      'Kundli Making service is currently paused. Please check back soon or contact support.',
      'KUNDLI_SERVICE_DISABLED'
    );
  }

  const firstName = sanitizePlainText(req.body.firstName, 80);
  const lastName = sanitizePlainText(req.body.lastName, 80);
  const placeOfBirth = sanitizePlainText(req.body.placeOfBirth, 180);
  const additionalQuestion = sanitizePlainText(req.body.additionalQuestion || '', 1500);

  const dobCheck = validateBirthDate(req.body.dateOfBirth);
  if (!dobCheck.valid) throw badRequest(dobCheck.reason, 'INVALID_DOB');

  const timeCheck = validateBirthTime12Hour(req.body.birthTime, req.body.birthTimePeriod);
  if (!timeCheck.valid) throw badRequest(timeCheck.reason, 'INVALID_BIRTH_TIME');

  // Guard against accidental rapid double submission of the exact same birth details (60s window)
  const recentCutoff = new Date(Date.now() - 60 * 1000);
  const duplicate = await KundliRequest.findOne({
    userId: req.auth.account._id,
    firstName,
    lastName,
    dateOfBirth: dobCheck.dateString,
    birthTime: timeCheck.birthTime,
    birthTimePeriod: timeCheck.birthTimePeriod,
    placeOfBirth,
    requestStatus: 'PENDING_PAYMENT',
    createdAt: { $gte: recentCutoff },
  });
  if (duplicate) {
    return res.status(200).json({
      success: true,
      data: formatUserSafeKundliRequest(duplicate),
      deduplicated: true,
    });
  }

  const requestId = await generateUniqueKundliCode();
  // Always calculate amount server-side from authoritative KundliServiceSetting (never trust client)
  const amount = Number(Number(settings.priceInr || 500).toFixed(2));

  const created = await KundliRequest.create({
    requestId,
    userId: req.auth.account._id, // Always from JWT middleware
    firstName,
    lastName,
    dateOfBirth: dobCheck.dateString,
    dateOfBirthSort: dobCheck.sortDate,
    birthTime: timeCheck.birthTime,
    birthTimePeriod: timeCheck.birthTimePeriod,
    placeOfBirth,
    additionalQuestion,
    amount,
    currency: 'INR',
    paymentStatus: 'PENDING',
    requestStatus: 'PENDING_PAYMENT',
    gatewayEnvironment: env.cashfreeEnvironment,
    statusHistory: [
      {
        oldStatus: 'NONE',
        newStatus: 'PENDING_PAYMENT',
        updatedBy: req.auth.account._id,
        updatedByRole: 'USER',
        updatedByName: `${firstName} ${lastName}`.trim(),
        updatedAt: new Date(),
        note: 'Kundli request created and awaiting Cashfree payment.',
      },
    ],
  });

  res.status(201).json({
    success: true,
    data: formatUserSafeKundliRequest(created),
  });
});

export const listMyKundliRequests = asyncHandler(async (req, res) => {
  const docs = await KundliRequest.find({ userId: req.auth.account._id })
    .sort({ createdAt: -1 })
    .limit(100);

  res.json({
    success: true,
    data: docs.map((d) => formatUserSafeKundliRequest(d)),
  });
});

export const getMyKundliRequestById = asyncHandler(async (req, res) => {
  const doc = await KundliRequest.findOne(resolveKundliLookup(req.params.id));
  if (!doc) throw notFound('Kundli request not found.');

  if (doc.userId.toString() !== req.auth.id) {
    throw forbidden('You are not authorized to view this Kundli request.');
  }

  res.json({
    success: true,
    data: formatUserSafeKundliRequest(doc),
  });
});

// =========================================================================
// Cashfree Payment APIs (reuses existing paymentService.js)
// =========================================================================
export const createKundliPaymentOrder = asyncHandler(async (req, res) => {
  const requestDoc = await KundliRequest.findOne(resolveKundliLookup(req.params.requestId));
  if (!requestDoc) throw notFound('Kundli request not found.');

  if (requestDoc.userId.toString() !== req.auth.id) {
    throw forbidden('You can only pay for your own Kundli request.');
  }

  const check = canRetryKundliPayment(requestDoc);
  if (!check.ok) throw badRequest(check.message, check.code);

  const order = await createOrReuseOrderForKundli({
    requestDoc,
    user: req.auth.account,
    requestedReturnUrl: req.body?.returnUrl,
    forceNewOrder: false,
  });

  res.status(order.reused ? 200 : 201).json({
    success: true,
    data: {
      requestId: requestDoc.requestId,
      orderId: order.orderId,
      cfOrderId: order.cfOrderId,
      paymentSessionId: order.paymentSessionId,
      checkoutMode: getCashfreeCheckoutMode(),
      environment: env.cashfreeEnvironment,
      amount: requestDoc.amount,
      currency: requestDoc.currency || 'INR',
      reused: order.reused,
    },
  });
});

export const retryKundliPayment = asyncHandler(async (req, res) => {
  const requestDoc = await KundliRequest.findOne(resolveKundliLookup(req.params.requestId));
  if (!requestDoc) throw notFound('Kundli request not found.');

  if (requestDoc.userId.toString() !== req.auth.id) {
    throw forbidden('You can only retry payment for your own Kundli request.');
  }

  const check = canRetryKundliPayment(requestDoc);
  if (!check.ok) throw badRequest(check.message, check.code);

  const forceNew =
    requestDoc.paymentStatus === 'FAILED' || requestDoc.paymentStatus === 'CANCELLED';

  const order = await createOrReuseOrderForKundli({
    requestDoc,
    user: req.auth.account,
    requestedReturnUrl: req.body?.returnUrl,
    forceNewOrder: forceNew,
  });

  res.status(order.reused ? 200 : 201).json({
    success: true,
    data: {
      requestId: requestDoc.requestId,
      orderId: order.orderId,
      cfOrderId: order.cfOrderId,
      paymentSessionId: order.paymentSessionId,
      checkoutMode: getCashfreeCheckoutMode(),
      environment: env.cashfreeEnvironment,
      amount: requestDoc.amount,
      currency: requestDoc.currency || 'INR',
      reused: order.reused,
    },
  });
});

export const getKundliPaymentStatus = asyncHandler(async (req, res) => {
  const requestDoc = await KundliRequest.findOne(resolveKundliLookup(req.params.requestId));
  if (!requestDoc) throw notFound('Kundli request not found.');

  if (req.auth.role === 'USER' && requestDoc.userId.toString() !== req.auth.id) {
    throw forbidden('You are not authorized to verify this Kundli payment.');
  }

  const requestedOrderId = String(req.query.orderId || requestDoc.paymentOrderId || '').trim();
  let amountMismatch = false;

  if (
    requestedOrderId &&
    requestDoc.paymentStatus !== 'PAID' &&
    isCashfreeConfigured() &&
    requestDoc.paymentAttempts.some((a) => a.orderId === requestedOrderId)
  ) {
    const [cfOrder, cfPayments] = await Promise.all([
      fetchCashfreeOrder(requestedOrderId),
      fetchCashfreeOrderPayments(requestedOrderId),
    ]);
    const outcome = resolvePaymentOutcomeFromCashfree({
      expectedAmount: requestDoc.amount,
      expectedCurrency: requestDoc.currency || 'INR',
      cfOrder,
      cfPayments,
    });
    amountMismatch = Boolean(outcome.amountMismatch);

    await applyVerifiedKundliOutcome({
      requestDoc,
      orderId: requestedOrderId,
      outcome,
      cfOrder,
      sourceLabel: 'Cashfree API Verification',
      userAccount: req.auth.role === 'USER' ? req.auth.account : null,
    });
  }

  res.json({
    success: true,
    data: {
      request: formatUserSafeKundliRequest(requestDoc),
      verified: requestDoc.paymentStatus === 'PAID',
      paymentStatus: requestDoc.paymentStatus,
      requestStatus: requestDoc.requestStatus,
      amountMismatch,
      failureReason: requestDoc.paymentStatus === 'PAID' ? '' : requestDoc.lastFailureReason || '',
    },
  });
});

export const handleKundliPaymentWebhook = asyncHandler(async (req, res) => {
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

  const requestDoc = await KundliRequest.findOne({
    $or: [{ paymentOrderId: orderId }, { 'paymentAttempts.orderId': orderId }],
  })
    .select('+webhookEvents')
    .populate('userId', 'email firstName lastName');

  if (!requestDoc) {
    return res.status(200).json({ received: true, ignored: 'REQUEST_NOT_FOUND' });
  }

  const eventKey = `${eventType}:${orderId}:${cfPaymentId || eventTime}`;
  const isDuplicate = (requestDoc.webhookEvents || []).some((e) => e.eventKey === eventKey);
  if (isDuplicate) {
    return res.status(200).json({ received: true, duplicate: true });
  }

  requestDoc.webhookEvents.push({
    eventKey,
    eventType,
    orderId,
    signatureVerified: true,
    receivedAt: new Date(),
    eventTime,
    statusObserved: String(paymentData?.payment_status || eventType),
  });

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
      // Fallback to verified webhook payload while still validating amount
    }
  }

  let outcome;
  if (
    eventType === 'PAYMENT_SUCCESS_WEBHOOK' ||
    String(cfOrder?.order_status || '').toUpperCase() === 'PAID'
  ) {
    outcome = resolvePaymentOutcomeFromCashfree({
      expectedAmount: requestDoc.amount,
      expectedCurrency: requestDoc.currency || 'INR',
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
      expectedAmount: requestDoc.amount,
      expectedCurrency: requestDoc.currency || 'INR',
      cfOrder,
      cfPayments,
    });
  }

  await applyVerifiedKundliOutcome({
    requestDoc,
    orderId,
    outcome,
    cfOrder,
    sourceLabel: `Cashfree Webhook (${eventType})`,
    userAccount: requestDoc.userId && requestDoc.userId.email ? requestDoc.userId : null,
  });

  res.status(200).json({ received: true, processed: true, paymentStatus: requestDoc.paymentStatus });
});

// =========================================================================
// Admin Management APIs
// =========================================================================
export const listAdminKundliRequests = asyncHandler(async (req, res) => {
  const {
    search = '',
    requestStatus = 'ALL',
    paymentStatus = 'ALL',
    dateFrom = '',
    dateTo = '',
    sort = 'newest',
  } = req.query;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 15));

  const filter = {};
  if (requestStatus && requestStatus !== 'ALL') {
    filter.requestStatus = String(requestStatus).toUpperCase();
  }
  if (paymentStatus && paymentStatus !== 'ALL') {
    filter.paymentStatus = String(paymentStatus).toUpperCase();
  }
  if (dateFrom || dateTo) {
    filter.createdAt = {};
    if (dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(String(dateFrom))) {
      filter.createdAt.$gte = new Date(`${dateFrom}T00:00:00.000Z`);
    }
    if (dateTo && /^\d{4}-\d{2}-\d{2}$/.test(String(dateTo))) {
      filter.createdAt.$lte = new Date(`${dateTo}T23:59:59.999Z`);
    }
    if (Object.keys(filter.createdAt).length === 0) delete filter.createdAt;
  }

  let sortSpec = { createdAt: -1 };
  if (sort === 'oldest') sortSpec = { createdAt: 1 };
  else if (sort === 'amount_desc') sortSpec = { amount: -1, createdAt: -1 };
  else if (sort === 'amount_asc') sortSpec = { amount: 1, createdAt: -1 };

  const allDocs = await KundliRequest.find(filter)
    .select('+adminNotes')
    .populate('userId', 'firstName lastName email mobile')
    .sort(sortSpec)
    .limit(500);

  const q = String(search || '').trim().toLowerCase();
  const filtered = q
    ? allDocs.filter((doc) => {
        const fullName = `${doc.firstName} ${doc.lastName}`.toLowerCase();
        const email = String(doc.userId?.email || '').toLowerCase();
        const mobile = String(doc.userId?.mobile || '').toLowerCase();
        return (
          doc.requestId.toLowerCase().includes(q) ||
          fullName.includes(q) ||
          email.includes(q) ||
          mobile.includes(q) ||
          doc.placeOfBirth.toLowerCase().includes(q)
        );
      })
    : allDocs;

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const paginated = filtered.slice((page - 1) * limit, page * limit);

  const [summaryAgg] = await KundliRequest.aggregate([
    {
      $group: {
        _id: null,
        totalRequests: { $sum: 1 },
        pendingPayment: { $sum: { $cond: [{ $eq: ['$requestStatus', 'PENDING_PAYMENT'] }, 1, 0] } },
        newCount: { $sum: { $cond: [{ $eq: ['$requestStatus', 'NEW'] }, 1, 0] } },
        processingCount: { $sum: { $cond: [{ $eq: ['$requestStatus', 'PROCESSING'] }, 1, 0] } },
        completedCount: { $sum: { $cond: [{ $eq: ['$requestStatus', 'COMPLETED'] }, 1, 0] } },
        deliveredCount: { $sum: { $cond: [{ $eq: ['$requestStatus', 'DELIVERED'] }, 1, 0] } },
        paidRevenue: { $sum: { $cond: [{ $eq: ['$paymentStatus', 'PAID'] }, '$amount', 0] } },
      },
    },
  ]);

  res.json({
    success: true,
    data: paginated.map((doc) => formatAdminKundliResponse(doc)),
    meta: {
      page,
      limit,
      total,
      totalPages,
      summary: summaryAgg
        ? {
            totalRequests: summaryAgg.totalRequests,
            pendingPayment: summaryAgg.pendingPayment,
            newCount: summaryAgg.newCount,
            processingCount: summaryAgg.processingCount,
            completedCount: summaryAgg.completedCount,
            deliveredCount: summaryAgg.deliveredCount,
            paidRevenue: summaryAgg.paidRevenue,
          }
        : {
            totalRequests: 0,
            pendingPayment: 0,
            newCount: 0,
            processingCount: 0,
            completedCount: 0,
            deliveredCount: 0,
            paidRevenue: 0,
          },
    },
  });
});

function formatAdminKundliResponse(doc) {
  const json = doc.toJSON();
  const userObj = doc.userId && typeof doc.userId === 'object' ? doc.userId : null;
  return {
    ...json,
    adminNotes: doc.adminNotes || '',
    user: userObj
      ? {
          id: userObj._id ? userObj._id.toString() : '',
          name: `${userObj.firstName || ''} ${userObj.lastName || ''}`.trim(),
          email: userObj.email || '',
          mobile: userObj.mobile || '',
        }
      : { id: json.userId ? String(json.userId) : '', name: '', email: '', mobile: '' },
  };
}

export const getAdminKundliRequestById = asyncHandler(async (req, res) => {
  const doc = await KundliRequest.findOne(resolveKundliLookup(req.params.id))
    .select('+adminNotes')
    .populate('userId', 'firstName lastName email mobile');
  if (!doc) throw notFound('Kundli request not found.');

  res.json({
    success: true,
    data: formatAdminKundliResponse(doc),
  });
});

export const updateKundliStatus = asyncHandler(async (req, res) => {
  const doc = await KundliRequest.findOne(resolveKundliLookup(req.params.id))
    .select('+adminNotes')
    .populate('userId', 'firstName lastName email mobile');
  if (!doc) throw notFound('Kundli request not found.');

  const nextStatus = String(req.body.status || '').toUpperCase();
  const note = sanitizePlainText(req.body.note || '', 500);
  const check = canTransitionKundliStatus(doc.requestStatus, nextStatus, doc.paymentStatus);
  if (!check.ok) {
    throw badRequest(check.message, check.code);
  }

  const now = new Date();
  const oldStatus = doc.requestStatus;
  const adminName = req.auth.account.fullName || req.auth.account.username || 'Admin';

  doc.requestStatus = nextStatus;
  doc.assignedAdmin = req.auth.account._id;
  doc.assignedAdminName = adminName;
  if (nextStatus === 'PROCESSING' && !doc.processingAt) doc.processingAt = now;
  if (nextStatus === 'COMPLETED' && !doc.completedAt) doc.completedAt = now;
  if (nextStatus === 'DELIVERED' && !doc.deliveredAt) doc.deliveredAt = now;

  doc.statusHistory.push({
    oldStatus,
    newStatus: nextStatus,
    updatedBy: req.auth.account._id,
    updatedByRole: 'ADMIN',
    updatedByName: adminName,
    updatedAt: now,
    note,
  });

  await doc.save();

  const userIdStr = doc.userId?._id ? doc.userId._id.toString() : String(doc.userId);
  const settings = await getOrCreateKundliSettings().catch(() => DEFAULT_KUNDLI_SETTINGS);
  await onKundliRequestStatusChanged({
    request: doc,
    oldStatus,
    newStatus: nextStatus,
    note,
    adminName,
    supportEmail: settings.supportEmail,
  }).catch(() => {});

  res.json({
    success: true,
    data: formatAdminKundliResponse(doc),
  });
});

export const updateKundliNotes = asyncHandler(async (req, res) => {
  const doc = await KundliRequest.findOne(resolveKundliLookup(req.params.id))
    .select('+adminNotes')
    .populate('userId', 'firstName lastName email mobile');
  if (!doc) throw notFound('Kundli request not found.');

  doc.adminNotes = sanitizePlainText(req.body.adminNotes || '', 3000);
  doc.assignedAdmin = req.auth.account._id;
  doc.assignedAdminName = req.auth.account.fullName || req.auth.account.username || 'Admin';
  await doc.save();

  res.json({
    success: true,
    data: formatAdminKundliResponse(doc),
  });
});

export const updateKundliDelivery = asyncHandler(async (req, res) => {
  const doc = await KundliRequest.findOne(resolveKundliLookup(req.params.id))
    .select('+adminNotes')
    .populate('userId', 'firstName lastName email mobile');
  if (!doc) throw notFound('Kundli request not found.');

  if (doc.paymentStatus !== 'PAID') {
    throw badRequest('Delivery information cannot be added for an unpaid request.', 'PAYMENT_REQUIRED');
  }

  const urlCheck = validateDeliveryUrl(req.body.deliveryUrl || '');
  if (!urlCheck.valid) {
    throw badRequest(urlCheck.reason, 'INVALID_DELIVERY_URL');
  }

  doc.deliveryMessage = sanitizePlainText(req.body.deliveryMessage || '', 1200);
  doc.deliveryUrl = urlCheck.url;

  const markDelivered = Boolean(req.body.markDelivered);
  if (markDelivered && doc.requestStatus !== 'DELIVERED') {
    const check = canTransitionKundliStatus(doc.requestStatus, 'DELIVERED', doc.paymentStatus);
    if (!check.ok) {
      throw badRequest(check.message, check.code);
    }
    const adminName = req.auth.account.fullName || req.auth.account.username || 'Admin';
    const now = new Date();
    const oldStatus = doc.requestStatus;
    doc.requestStatus = 'DELIVERED';
    doc.deliveredAt = now;
    doc.assignedAdmin = req.auth.account._id;
    doc.assignedAdminName = adminName;
    doc.statusHistory.push({
      oldStatus,
      newStatus: 'DELIVERED',
      updatedBy: req.auth.account._id,
      updatedByRole: 'ADMIN',
      updatedByName: adminName,
      updatedAt: now,
      note: 'Delivery details saved and request marked as Delivered.',
    });

    const userIdStr = doc.userId?._id ? doc.userId._id.toString() : String(doc.userId);
    const settings = await getOrCreateKundliSettings().catch(() => DEFAULT_KUNDLI_SETTINGS);
    await onKundliRequestStatusChanged({
      request: doc,
      oldStatus,
      newStatus: 'DELIVERED',
      note: doc.deliveryMessage || 'Your completed Janam Kundli is ready in your dashboard.',
      adminName,
      supportEmail: settings.supportEmail,
    }).catch(() => {});
  }

  await doc.save();

  res.json({
    success: true,
    data: formatAdminKundliResponse(doc),
  });
});

export const getAdminKundliSettings = asyncHandler(async (_req, res) => {
  const settings = await getOrCreateKundliSettings();
  res.json({
    success: true,
    data: {
      ...settings.toJSON(),
      paymentGatewayConfigured: isCashfreeConfigured(),
      gatewayEnvironment: env.cashfreeEnvironment,
    },
  });
});

export const updateAdminKundliSettings = asyncHandler(async (req, res) => {
  const settings = await getOrCreateKundliSettings();
  const fields = [
    'enabled',
    'priceInr',
    'heroHeading',
    'heroSubheading',
    'heroDescription',
    'ctaText',
    'expectedDeliveryMessage',
    'supportPhone',
    'supportEmail',
    'serviceDescription',
  ];

  for (const field of fields) {
    if (req.body[field] !== undefined) {
      if (typeof req.body[field] === 'string') {
        settings[field] = sanitizePlainText(req.body[field], 1000);
      } else {
        settings[field] = req.body[field];
      }
    }
  }
  settings.currency = 'INR';
  settings.updatedBy = req.auth.account._id;
  await settings.save();

  emitContentChange({
    entityType: 'KUNDLI_SETTING',
    entityId: String(settings._id),
    eventType: 'UPDATED',
    affectedPath: '/kundli-making',
    summary: 'Kundli making service settings updated.',
    adminId: req.auth?.account?._id || null,
  });

  res.json({
    success: true,
    data: {
      ...settings.toJSON(),
      paymentGatewayConfigured: isCashfreeConfigured(),
      gatewayEnvironment: env.cashfreeEnvironment,
    },
  });
});
