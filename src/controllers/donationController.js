import fs from 'fs';
import path from 'path';
import { Donation } from '../models/Donation.js';
import { DonationCategory } from '../models/DonationCategory.js';
import { env } from '../config/env.js';
import {
  createCashfreeOrder,
  fetchCashfreeOrder,
  fetchCashfreeOrderPayments,
  generateCashfreeOrderId,
  isCashfreeConfigured,
  resolvePaymentOutcomeFromCashfree,
  verifyCashfreeWebhookSignature,
} from '../services/paymentService.js';
import {
  generateDonationReceiptBuffer,
  generateReceiptAccessToken,
  hashReceiptToken,
  generateReceiptNumber,
  isReceiptServiceAvailable,
  saveReceiptPDF,
  nextReceiptSequence,
  isReceiptTokenExpired,
} from '../services/receiptService.js';
import {
  sendDonationSuccessEmail,
  sendDonationFailedEmail,
  sendAdminDonationAlertEmail,
  sendAdminDonationPaymentSuccessEmail,
} from '../services/emailService.js';
import {
  onDonationCreated,
  onDonationPaymentVerified,
  onDonationPaymentFailed,
} from '../services/notificationService.js';
import { badRequest, conflict, notFound, serviceUnavailable } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { amountsMatch } from '../services/paymentRules.js';

function buildReturnUrl(donationReference) {
  return `${env.frontendUrl.replace(/\/$/, '')}/donation/success?reference=${encodeURIComponent(donationReference)}`;
}

function buildNotifyUrl() {
  return `${env.backendUrl.replace(/\/$/, '')}/api/v1/donation/webhook/cashfree`;
}

function buildSanitizedDonation(donation) {
  return {
    donationReference: donation.donationReference,
    paymentStatus: donation.paymentStatus,
    receiptStatus: donation.receiptStatus,
    emailStatus: donation.emailStatus,
    amount: donation.amount,
    currency: donation.currency,
    categorySnapshot: donation.categorySnapshot,
    cashfreeOrderId: donation.cashfreeOrderId,
    cfOrderId: donation.cfOrderId,
    cashfreePaymentId: donation.cashfreePaymentId,
    paymentCompletedAt: donation.paymentCompletedAt,
    receiptNumber: donation.receiptNumber,
    totalAttempts: donation.totalAttempts,
    createdAt: donation.createdAt,
    updatedAt: donation.updatedAt,
  };
}

async function appendAuditEvent(donation, event, source, details = {}) {
  donation.auditEvents.push({ event, timestamp: new Date(), source, details });
  await donation.save();
}

function getMinMaxAmount() {
  const min = Number(env.donationMinAmount) || 501;
  const max = Number(env.donationMaxAmount) || 210000;
  return { min, max };
}

export const getDonationConfig = asyncHandler(async (_req, res) => {
  const { min, max } = getMinMaxAmount();
  res.json({ success: true, data: { minAmount: min, maxAmount: max } });
});

/**
 * Merchant order_id sent to Cashfree. New records store it in cashfreeOrderId;
 * legacy records (created before cfOrderId existed) stored cf_order_id there and
 * only recorded the merchant id in the payment_order_created audit event.
 */
function resolveMerchantOrderId(donation) {
  const fromAudit = (donation.auditEvents || []).find((e) => e.event === 'payment_order_created');
  return String(fromAudit?.details?.orderId || donation.cashfreeOrderId || donation.donationReference || '');
}

/**
 * Issue a receipt for a SUCCESS donation: claim an atomic sequence number,
 * persist receipt fields (retrying on a duplicate-key race), and return the
 * raw access token (only its hash is stored). The receipt number is set on the
 * document BEFORE rendering the PDF so it appears in the file.
 * Returns the raw token, or null when receipts are unavailable/failed.
 */
async function issueReceipt(donation) {
  if (!isReceiptServiceAvailable()) {
    donation.receiptStatus = 'FAILED';
    donation.auditEvents.push({
      event: 'receipt_failed',
      timestamp: new Date(),
      source: 'system',
      details: { error: 'pdfkit not installed' },
    });
    return null;
  }

  let lastError = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const sequence = await nextReceiptSequence();
      const receiptNumber = generateReceiptNumber({ year: true, sequence });
      const rawToken = generateReceiptAccessToken();
      donation.receiptNumber = receiptNumber;
      const buffer = await generateDonationReceiptBuffer(donation);
      const saved = await saveReceiptPDF(buffer, receiptNumber);
      donation.receiptGeneratedAt = new Date();
      donation.receiptAccessTokenHash = hashReceiptToken(rawToken);
      donation.receiptStatus = 'GENERATED';
      donation.auditEvents.push({
        event: 'receipt_generated',
        timestamp: new Date(),
        source: 'system',
        details: { receiptNumber, filePath: saved.filePath },
      });
      await donation.save();
      return rawToken;
    } catch (err) {
      lastError = err;
      // Duplicate receiptNumber (unique index) from a concurrent verify+webhook race: retry with a fresh sequence.
      if (err && err.code === 11000 && attempt < 4) continue;
      break;
    }
  }

  donation.receiptStatus = 'FAILED';
  donation.auditEvents.push({
    event: 'receipt_failed',
    timestamp: new Date(),
    source: 'system',
    details: { error: lastError ? lastError.message : 'Unknown receipt generation error' },
  });
  return null;
}

export const listDonationCategories = asyncHandler(async (_req, res) => {
  const categories = await DonationCategory.find({ isActive: true })
    .sort({ displayOrder: 1, createdAt: 1 })
    .lean();
  res.json({ success: true, data: categories.map((c) => ({ ...c, id: c._id.toString() })) });
});

export const getDonationCategoryBySlug = asyncHandler(async (req, res) => {
  const category = await DonationCategory.findOne({ slug: req.params.slug, isActive: true }).lean();
  if (!category) throw notFound('Donation category not found.');
  res.json({ success: true, data: { ...category, id: category._id.toString() } });
});

export const createDonation = asyncHandler(async (req, res) => {
  const {
    category: categoryRef,
    firstName,
    lastName,
    email,
    mobile,
    address,
    city,
    state,
    pincode,
    amount,
    message,
    consent,
  } = req.body;

  const { min, max } = getMinMaxAmount();

  const amountNum = Number(amount);
  if (!Number.isFinite(amountNum) || amountNum <= 0 || amountNum < min || amountNum > max) {
    throw badRequest(`Amount must be between ₹${min} and ₹${max}.`, 'INVALID_DONATION_AMOUNT');
  }

  const amountInPaise = Math.round(amountNum * 100);

  let category;
  if (/^[0-9a-fA-F]{24}$/.test(String(categoryRef))) {
    category = await DonationCategory.findById(categoryRef);
  } else {
    category = await DonationCategory.findOne({ slug: String(categoryRef) });
  }
  if (!category || !category.isActive) {
    throw notFound('Donation category not found or inactive.');
  }

  // Fail fast BEFORE persisting anything: a missing gateway must not leave orphan donations.
  if (!isCashfreeConfigured()) {
    throw badRequest('Cashfree payment gateway is not configured on the server.', 'PAYMENT_GATEWAY_NOT_CONFIGURED');
  }

  const donationReference = generateCashfreeOrderId(`DON_${Date.now()}`, 1);

  const donation = await Donation.create({
    donationReference,
    donor: {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email: email.trim().toLowerCase(),
      mobile: mobile.trim(),
      address: address ? address.trim() : '',
      city: city ? city.trim() : '',
      state: state ? state.trim() : '',
      pincode: pincode ? pincode.trim() : '',
    },
    category: category._id,
    categorySnapshot: {
      nameHindi: category.nameHindi,
      nameEnglish: category.nameEnglish,
    },
    message: message ? message.trim() : '',
    amount: amountNum,
    amountInPaise,
    currency: 'INR',
    paymentStatus: 'PENDING',
    receiptStatus: 'PENDING',
    emailStatus: 'PENDING',
    totalAttempts: 0,
    lastPaymentAttemptAt: new Date(),
    auditEvents: [
      { event: 'donation_created', timestamp: new Date(), source: 'user', details: { category: category.nameEnglish, amount: amountNum } },
    ],
  });

  const orderId = generateCashfreeOrderId(donationReference, 1);
  const returnUrl = buildReturnUrl(donationReference);
  const notifyUrl = buildNotifyUrl();

  let cfOrder;
  try {
    cfOrder = await createCashfreeOrder({
      orderId,
      amount: amountNum,
      currency: 'INR',
      customer: {
        id: donationReference,
        name: `${firstName.trim()} ${lastName.trim()}`.trim(),
        email: email.trim(),
        phone: mobile.trim(),
      },
      bookingCode: donationReference,
      pujaMode: 'DONATION',
      returnUrl,
      notifyUrl,
    });
  } catch (err) {
    // Do not leave a payable-looking PENDING orphan when Cashfree rejects the order.
    donation.paymentStatus = 'FAILED';
    donation.failureReason = err.message || 'Cashfree order creation failed.';
    donation.auditEvents.push({
      event: 'payment_order_failed',
      timestamp: new Date(),
      source: 'cashfree',
      details: { orderId, amount: amountNum, error: err.message },
    });
    await donation.save().catch(() => {});
    throw err;
  }

  // cashfreeOrderId = merchant order_id (verify/webhook key); cfOrderId = Cashfree's internal id.
  donation.cashfreeOrderId = orderId;
  donation.cfOrderId = String(cfOrder.cf_order_id || '');
  donation.totalAttempts = (donation.totalAttempts || 0) + 1;
  donation.lastPaymentAttemptAt = new Date();
  donation.auditEvents.push({
    event: 'payment_order_created',
    timestamp: new Date(),
    source: 'cashfree',
    details: { orderId, cfOrderId: donation.cashfreeOrderId, amount: amountNum },
  });
  await donation.save();

  await onDonationCreated({ donation }).catch((err) => console.error('[DONATION] Admin alert failed:', err.message));

  res.status(201).json({
    success: true,
    data: {
      donationReference: donation.donationReference,
      orderId: donation.cashfreeOrderId,
      cfOrderId: donation.cfOrderId,
      paymentSessionId: cfOrder.payment_session_id,
      checkoutMode: env.cashfreeEnvironment === 'PRODUCTION' ? 'production' : 'sandbox',
      environment: env.cashfreeEnvironment,
      amount: donation.amount,
      currency: donation.currency,
      category: donation.categorySnapshot,
    },
  });
});

export const getDonationStatus = asyncHandler(async (req, res) => {
  const donation = await Donation.findOne({ donationReference: req.params.reference }).lean();
  if (!donation) throw notFound('Donation not found.');
  res.json({ success: true, data: buildSanitizedDonation(donation) });
});

export const retryDonation = asyncHandler(async (req, res) => {
  const donation = await Donation.findOne({ donationReference: req.params.reference });
  if (!donation) throw notFound('Donation not found.');

  if (donation.paymentStatus === 'SUCCESS') {
    throw badRequest('This donation has already been paid successfully.', 'DONATION_ALREADY_PAID');
  }

  if (!isCashfreeConfigured()) {
    throw badRequest('Cashfree payment gateway is not configured on the server.', 'PAYMENT_GATEWAY_NOT_CONFIGURED');
  }

  const attempt = (donation.totalAttempts || 0) + 1;
  const orderId = generateCashfreeOrderId(donation.donationReference, attempt);

  let cfOrder;
  try {
    cfOrder = await createCashfreeOrder({
      orderId,
      amount: donation.amount,
      currency: donation.currency || 'INR',
      customer: {
        id: donation.donationReference,
        name: `${donation.donor.firstName} ${donation.donor.lastName}`.trim(),
        email: donation.donor.email,
        phone: donation.donor.mobile,
      },
      bookingCode: donation.donationReference,
      pujaMode: 'DONATION',
      returnUrl: buildReturnUrl(donation.donationReference),
      notifyUrl: buildNotifyUrl(),
    });
  } catch (err) {
    donation.failureReason = err.message || 'Cashfree order creation failed.';
    donation.auditEvents.push({
      event: 'payment_retry_order_failed',
      timestamp: new Date(),
      source: 'cashfree',
      details: { orderId, error: err.message },
    });
    await donation.save().catch(() => {});
    throw err;
  }

  donation.cashfreeOrderId = orderId;
  donation.cfOrderId = String(cfOrder.cf_order_id || '');
  donation.paymentStatus = 'PENDING';
  donation.failureReason = '';
  donation.totalAttempts = attempt;
  donation.lastPaymentAttemptAt = new Date();
  donation.auditEvents.push({
    event: 'payment_retry_order_created',
    timestamp: new Date(),
    source: 'cashfree',
    details: { orderId, cfOrderId: donation.cfOrderId, amount: donation.amount },
  });
  await donation.save();

  res.status(201).json({
    success: true,
    data: {
      donationReference: donation.donationReference,
      orderId: donation.cashfreeOrderId,
      cfOrderId: donation.cfOrderId,
      paymentSessionId: cfOrder.payment_session_id,
      checkoutMode: env.cashfreeEnvironment === 'PRODUCTION' ? 'production' : 'sandbox',
      environment: env.cashfreeEnvironment,
      amount: donation.amount,
      currency: donation.currency,
      category: donation.categorySnapshot,
    },
  });
});

export const verifyDonationPayment = asyncHandler(async (req, res) => {
  const donation = await Donation.findOne({ donationReference: req.params.reference });
  if (!donation) throw notFound('Donation not found.');

  // Already verified earlier (e.g. page refresh): report success without a new Cashfree call.
  // The raw receipt token is single-disclosure and cannot be re-issued here.
  if (donation.paymentStatus === 'SUCCESS') {
    return res.json({
      success: true,
      data: { ...buildSanitizedDonation(donation), verified: true, receiptNumber: donation.receiptNumber },
    });
  }

  if (!isCashfreeConfigured()) {
    throw badRequest('Cashfree payment gateway is not configured on the server.', 'PAYMENT_GATEWAY_NOT_CONFIGURED');
  }

  const merchantOrderId = resolveMerchantOrderId(donation);
  const [cfOrder, cfPayments] = await Promise.all([
    fetchCashfreeOrder(merchantOrderId),
    fetchCashfreeOrderPayments(merchantOrderId),
  ]).catch((err) => {
    console.error('[DONATION_VERIFY] Cashfree fetch failed:', err.message);
    return [null, []];
  });

  const outcome = resolvePaymentOutcomeFromCashfree({
    expectedAmount: donation.amount,
    expectedCurrency: donation.currency,
    cfOrder: cfOrder || {},
    cfPayments: Array.isArray(cfPayments) ? cfPayments : [],
  });

  // Atomic transition: only PENDING -> terminal state, prevents concurrent double-processing
  if (outcome.status === 'PAID' && donation.paymentStatus === 'PENDING') {
    const alreadyPaid = await Donation.findOne({ donationReference: req.params.reference, paymentStatus: 'SUCCESS' });
    if (alreadyPaid && alreadyPaid._id.toString() !== donation._id.toString()) {
      donation.paymentStatus = 'FAILED';
      donation.failureReason = 'Duplicate successful payment detected for same reference.';
      await donation.save();
      await appendAuditEvent(donation, 'payment_duplicate_success', 'system', {});
      return res.json({
        success: true,
        data: { ...buildSanitizedDonation(donation), verified: false, alreadyPaid: true },
      });
    }

    donation.paymentStatus = 'SUCCESS';
    donation.paymentCompletedAt = new Date();
    donation.cashfreePaymentId = outcome.cfPayment?.cf_payment_id || donation.cashfreePaymentId;
    donation.auditEvents.push({
      event: 'payment_successful',
      timestamp: new Date(),
      source: 'cashfree_api',
      details: { orderId: donation.cashfreeOrderId, paymentId: donation.cashfreePaymentId, amount: donation.amount },
    });

    // Generate receipt (separate lifecycle from payment)
    const rawReceiptToken = await issueReceipt(donation);

    await donation.save();

    // Send email (separate lifecycle, failure does not fail donation)
    const emailTo = donation.donor.email;
    if (emailTo) {
      try {
        const result = await sendDonationSuccessEmail({
          to: emailTo,
          donation: donation.toJSON(),
          receipt: donation.receiptNumber && rawReceiptToken
            ? { receiptNumber: donation.receiptNumber, token: rawReceiptToken }
            : null,
        });
        donation.emailStatus = result.delivered ? 'SENT' : 'FAILED';
        donation.auditEvents.push({
          event: donation.emailStatus === 'SENT' ? 'email_sent' : 'email_failed',
          timestamp: new Date(),
          source: 'brevo',
          details: { to: emailTo, delivered: result.delivered },
        });
        await donation.save();
      } catch (err) {
        donation.emailStatus = 'FAILED';
        donation.auditEvents.push({
          event: 'email_failed',
          timestamp: new Date(),
          source: 'brevo',
          details: { error: err.message },
        });
        await donation.save();
      }
    }

    await onDonationPaymentVerified({ donation }).catch((err) => console.error('[DONATION] Notification failed:', err.message));

    return res.json({
      success: true,
      data: {
        ...buildSanitizedDonation(donation),
        verified: true,
        receiptNumber: donation.receiptNumber,
        receiptToken: rawReceiptToken,
      },
    });
  }

  if (outcome.status === 'FAILED' || outcome.status === 'CANCELLED' || outcome.status === 'USER_DROPPED') {
    if (donation.paymentStatus === 'PENDING') {
      donation.paymentStatus = outcome.status === 'USER_DROPPED' ? 'USER_DROPPED' : 'FAILED';
      donation.auditEvents.push({
        event: outcome.status === 'USER_DROPPED' ? 'payment_user_dropped' : 'payment_failed',
        timestamp: new Date(),
        source: 'cashfree_api',
        details: { reason: outcome.reason, orderId: donation.cashfreeOrderId },
      });
      await donation.save();

      if (outcome.status === 'FAILED' || outcome.status === 'CANCELLED') {
        const emailTo = donation.donor.email;
        if (emailTo) {
          try {
            await sendDonationFailedEmail({ to: emailTo, donation: donation.toJSON(), reason: outcome.reason || 'Payment not completed.' });
            donation.emailStatus = 'SENT';
            donation.auditEvents.push({ event: 'email_sent', timestamp: new Date(), source: 'brevo', details: { to: emailTo } });
            await donation.save();
          } catch (err) {
            donation.emailStatus = 'FAILED';
            donation.auditEvents.push({ event: 'email_failed', timestamp: new Date(), source: 'brevo', details: { error: err.message } });
            await donation.save();
          }
        }
        await onDonationPaymentFailed({ donation, reason: outcome.reason || '' }).catch(() => {});
      }
    }
    return res.json({
      success: true,
      data: { ...buildSanitizedDonation(donation), verified: false, outcomeStatus: donation.paymentStatus, failureReason: outcome.reason },
    });
  }

  // Still PENDING
  return res.json({
    success: true,
    data: { ...buildSanitizedDonation(donation), verified: false, outcomeStatus: 'PENDING', failureReason: outcome.reason },
  });
});

export const handleDonationWebhook = asyncHandler(async (req, res) => {
  const timestampHeader = req.headers['x-webhook-timestamp'];
  const signatureHeader = req.headers['x-webhook-signature'];
  const rawBody = req.rawBody;

  if (!rawBody) {
    return res.status(400).json({ received: false, reason: 'MISSING_RAW_BODY' });
  }

  const verification = verifyCashfreeWebhookSignature({
    rawBody,
    timestampHeader,
    signatureHeader,
  });

  if (!verification.valid) {
    return res.status(401).json({ received: false, reason: `WEBHOOK_SIGNATURE_INVALID: ${verification.reason}` });
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return res.status(400).json({ received: false, reason: 'WEBHOOK_INVALID_JSON' });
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

  const donation = await Donation.findOne({
    $or: [
      { cashfreeOrderId: orderId },
      { cfOrderId: orderId },
      { donationReference: orderId },
      // Legacy records: merchant order_id only exists in the audit trail.
      { 'auditEvents.details.orderId': orderId },
    ],
  });
  if (!donation) {
    return res.status(200).json({ received: true, ignored: 'ORDER_NOT_FOUND' });
  }

  const eventKey = `${eventType}:${orderId}:${cfPaymentId || eventTime}`;
  const isDuplicate = (donation.auditEvents || []).some(
    (e) => e.event === 'webhook_processed' && String(e.details?.eventKey || '') === eventKey
  );
  if (isDuplicate) {
    return res.status(200).json({ received: true, duplicate: true });
  }

  donation.auditEvents.push({
    event: 'webhook_processed',
    timestamp: new Date(),
    source: 'cashfree_webhook',
    details: { eventKey, eventType, orderId, cfPaymentId, statusObserved: String(paymentData?.payment_status || eventType) },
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
      // Fallback to signature-verified webhook body
    }
  }

  let outcome;
  if (eventType === 'PAYMENT_SUCCESS_WEBHOOK' || String(cfOrder?.order_status || '').toUpperCase() === 'PAID') {
    outcome = resolvePaymentOutcomeFromCashfree({
      expectedAmount: donation.amount,
      expectedCurrency: donation.currency,
      cfOrder: { ...cfOrder, order_status: cfOrder.order_status || 'PAID' },
      cfPayments,
    });
  } else if (eventType === 'PAYMENT_USER_DROPPED_WEBHOOK') {
    outcome = { status: 'USER_DROPPED', reason: paymentData?.payment_message || 'User dropped off during checkout.', cfPayment: paymentData, amountMismatch: false };
  } else if (eventType === 'PAYMENT_FAILED_WEBHOOK') {
    outcome = { status: 'FAILED', reason: paymentData?.payment_message || 'Payment failed at Cashfree.', cfPayment: paymentData, amountMismatch: false };
  } else {
    outcome = resolvePaymentOutcomeFromCashfree({
      expectedAmount: donation.amount,
      expectedCurrency: donation.currency,
      cfOrder,
      cfPayments,
    });
  }

  if (outcome.status === 'PAID' && donation.paymentStatus === 'PENDING') {
    const alreadyPaid = await Donation.findOne({ donationReference: donation.donationReference, paymentStatus: 'SUCCESS', _id: { $ne: donation._id } });
    if (alreadyPaid) {
      donation.paymentStatus = 'FAILED';
      donation.auditEvents.push({ event: 'payment_duplicate_success', timestamp: new Date(), source: 'webhook', details: {} });
      await donation.save();
      return res.status(200).json({ received: true, processed: true, status: donation.paymentStatus, alreadyPaid: true });
    }

    donation.paymentStatus = 'SUCCESS';
    donation.paymentCompletedAt = new Date();
    donation.cashfreePaymentId = outcome.cfPayment?.cf_payment_id || donation.cashfreePaymentId;
    donation.auditEvents.push({
      event: 'payment_successful',
      timestamp: new Date(),
      source: 'cashfree_webhook',
      details: { orderId: donation.cashfreeOrderId, paymentId: donation.cashfreePaymentId, amount: donation.amount },
    });

    const rawReceiptToken = await issueReceipt(donation);

    await donation.save();

    const emailTo = donation.donor.email;
    if (emailTo) {
      try {
        const result = await sendDonationSuccessEmail({
          to: emailTo,
          donation: donation.toJSON(),
          receipt: donation.receiptNumber && rawReceiptToken
            ? { receiptNumber: donation.receiptNumber, token: rawReceiptToken }
            : null,
        });
        donation.emailStatus = result.delivered ? 'SENT' : 'FAILED';
        donation.auditEvents.push({
          event: donation.emailStatus === 'SENT' ? 'email_sent' : 'email_failed',
          timestamp: new Date(),
          source: 'brevo',
          details: { to: emailTo, delivered: result.delivered },
        });
        await donation.save();
      } catch (err) {
        donation.emailStatus = 'FAILED';
        donation.auditEvents.push({ event: 'email_failed', timestamp: new Date(), source: 'brevo', details: { error: err.message } });
        await donation.save();
      }
    }

    await onDonationPaymentVerified({ donation }).catch(() => {});

    return res.status(200).json({ received: true, processed: true, status: donation.paymentStatus });
  }

  if (outcome.status === 'FAILED' || outcome.status === 'CANCELLED' || outcome.status === 'USER_DROPPED') {
    if (donation.paymentStatus === 'PENDING') {
      donation.paymentStatus = outcome.status === 'USER_DROPPED' ? 'USER_DROPPED' : 'FAILED';
      donation.auditEvents.push({
        event: outcome.status === 'USER_DROPPED' ? 'payment_user_dropped' : 'payment_failed',
        timestamp: new Date(),
        source: 'cashfree_webhook',
        details: { reason: outcome.reason },
      });
      await donation.save();

      if (outcome.status === 'FAILED' || outcome.status === 'CANCELLED') {
        const emailTo = donation.donor.email;
        if (emailTo) {
          try {
            await sendDonationFailedEmail({ to: emailTo, donation: donation.toJSON(), reason: outcome.reason || 'Payment not completed.' });
            donation.emailStatus = 'SENT';
            donation.auditEvents.push({ event: 'email_sent', timestamp: new Date(), source: 'brevo', details: { to: emailTo } });
            await donation.save();
          } catch (err) {
            donation.emailStatus = 'FAILED';
            donation.auditEvents.push({ event: 'email_failed', timestamp: new Date(), source: 'brevo', details: { error: err.message } });
            await donation.save();
          }
        }
        await onDonationPaymentFailed({ donation, reason: outcome.reason || '' }).catch(() => {});
      }
    }
    return res.status(200).json({ received: true, processed: true, status: donation.paymentStatus });
  }

  return res.status(503).json({ received: false, reason: 'TEMPORARY_PROCESSING_FAILURE' });
});

// Receipts generated before embedded Unicode fonts existed are corrupted
// (WinAnsi Helvetica). If such a legacy file is downloaded, regenerate it
// in place from the donation record — same receipt number and token, so
// existing links/emails keep working. Missing files stay missing (404).
async function ensureReceiptFileCurrent(donation) {
  const filePath = path.resolve(process.cwd(), env.uploadDir, 'receipts', `${donation.receiptNumber}.pdf`);
  if (!fs.existsSync(filePath) || !isReceiptServiceAvailable()) return filePath;
  try {
    const existing = fs.readFileSync(filePath).toString('latin1');
    if (existing.includes('FontFile2')) return filePath;
    const buffer = await generateDonationReceiptBuffer(donation);
    const saved = await saveReceiptPDF(buffer, donation.receiptNumber);
    return saved.filePath;
  } catch (err) {
    console.error('[DONATION_RECEIPT] Legacy receipt regeneration failed:', err.message);
    return filePath;
  }
}

export const downloadReceipt = asyncHandler(async (req, res) => {
  const { token } = req.params;
  if (!token || typeof token !== 'string') {
    throw badRequest('Receipt token is required.', 'MISSING_RECEIPT_TOKEN');
  }

  const tokenHash = hashReceiptToken(token);
  const donationByHash = await Donation.findOne({ receiptAccessTokenHash: tokenHash });
  if (!donationByHash) throw notFound('Invalid or expired receipt token.');

  // Check token expiry (HIGH-002: 90-day TTL)
  if (donationByHash.receiptGeneratedAt && isReceiptTokenExpired(donationByHash.receiptGeneratedAt)) {
    throw notFound('Receipt access token has expired.', 'TOKEN_EXPIRED');
  }

  if (donationByHash.paymentStatus !== 'SUCCESS') {
    throw notFound('Receipt is not available for this donation.');
  }
  if (donationByHash.receiptStatus !== 'GENERATED') {
    throw badRequest('Receipt generation failed or pending.', 'RECEIPT_NOT_AVAILABLE');
  }
  if (donationByHash.receiptAccessTokenRevoked) {
    throw notFound('Receipt access token has been revoked.', 'TOKEN_REVOKED');
  }

  const filePath = path.resolve(process.cwd(), env.uploadDir, 'receipts', `${donationByHash.receiptNumber}.pdf`);
  if (!fs.existsSync(filePath)) {
    throw notFound('Receipt file not found on server.', 'RECEIPT_FILE_NOT_FOUND');
  }
  const currentPath = await ensureReceiptFileCurrent(donationByHash);

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${donationByHash.receiptNumber}.pdf"`);
  res.sendFile(currentPath);
});

// Admin-only receipt download by donation id (admins never hold the donor's raw token).
export const downloadDonationReceiptAdmin = asyncHandler(async (req, res) => {
  const donation = await Donation.findById(req.params.id);
  if (!donation) throw notFound('Donation not found.');
  if (donation.paymentStatus !== 'SUCCESS' || donation.receiptStatus !== 'GENERATED' || !donation.receiptNumber) {
    throw notFound('Receipt is not available for this donation.');
  }
  const filePath = path.resolve(process.cwd(), env.uploadDir, 'receipts', `${donation.receiptNumber}.pdf`);
  if (!fs.existsSync(filePath)) {
    throw notFound('Receipt file not found on server.', 'RECEIPT_FILE_NOT_FOUND');
  }
  const currentPath = await ensureReceiptFileCurrent(donation);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${donation.receiptNumber}.pdf"`);
  res.sendFile(currentPath);
});

export const revokeReceiptToken = asyncHandler(async (req, res) => {
  const { reference } = req.params;
  const donation = await Donation.findOne({ donationReference: reference });
  if (!donation) throw notFound('Donation not found.');

  if (donation.paymentStatus !== 'SUCCESS') {
    throw badRequest('Receipt token can only be revoked for successful donations.');
  }

  donation.receiptAccessTokenRevoked = true;
  donation.receiptAccessTokenRevokedAt = new Date();
  donation.auditEvents.push({
    event: 'token_revoked',
    timestamp: new Date(),
    source: 'user',
    details: { donationReference: donation.donationReference },
  });
  await donation.save();

  res.json({ success: true, message: 'Receipt access token revoked.' });
});

const ALLOWED_ADMIN_SORTS = ['createdAt', '-createdAt', 'amount', '-amount'];

// Resolve a category filter given as ObjectId, slug, or English/Hindi name.
async function buildCategoryFilter(categoryValue) {
  const value = String(categoryValue || '').trim();
  if (!value) return {};
  if (/^[0-9a-fA-F]{24}$/.test(value)) return { category: value };
  const category = await DonationCategory.findOne({
    $or: [{ slug: value }, { nameEnglish: value }, { nameHindi: value }],
  })
    .select('_id')
    .lean();
  if (category) return { category: category._id };
  return { 'categorySnapshot.nameEnglish': value };
}

export const listDonationsAdmin = asyncHandler(async (req, res) => {
  const {
    page = 1,
    limit = 20,
    search = '',
    status = 'ALL',
    category = '',
    dateFrom = '',
    dateTo = '',
    sort = '-createdAt',
  } = req.query;

  const filter = {};
  if (status && status !== 'ALL') filter.paymentStatus = String(status).toUpperCase();
  Object.assign(filter, await buildCategoryFilter(category));
  if (dateFrom || dateTo) {
    filter.createdAt = {};
    if (dateFrom) filter.createdAt.$gte = new Date(dateFrom);
    if (dateTo) filter.createdAt.$lte = new Date(dateTo);
  }

  const q = String(search || '').trim();
  if (q) {
    const safe = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(safe, 'i');
    filter.$or = [
      { donationReference: re },
      { 'donor.firstName': re },
      { 'donor.lastName': re },
      { 'donor.email': re },
      { 'donor.mobile': re },
      { receiptNumber: re },
    ];
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
  const skip = (pageNum - 1) * limitNum;
  const sortField = ALLOWED_ADMIN_SORTS.includes(String(sort)) ? String(sort) : '-createdAt';

  const [items, total] = await Promise.all([
    Donation.find(filter).sort(sortField).skip(skip).limit(limitNum).lean(),
    Donation.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: items.map((d) => ({
      id: d._id.toString(),
      donationReference: d.donationReference,
      receiptNumber: d.receiptNumber || null,
      donorName: `${d.donor?.firstName || ''} ${d.donor?.lastName || ''}`.trim(),
      email: d.donor?.email || '',
      mobile: d.donor?.mobile || '',
      category: d.categorySnapshot?.nameEnglish || d.categorySnapshot?.nameHindi || '—',
      amount: d.amount,
      paymentStatus: d.paymentStatus,
      receiptStatus: d.receiptStatus,
      emailStatus: d.emailStatus,
      paymentId: d.cashfreePaymentId || '',
      date: d.createdAt,
      totalAttempts: d.totalAttempts,
    })),
    meta: {
      page: pageNum,
      limit: limitNum,
      total,
      totalPages: Math.max(1, Math.ceil(total / limitNum)),
    },
  });
});

export const getDonationDetailAdmin = asyncHandler(async (req, res) => {
  const donation = await Donation.findById(req.params.id).populate('category', 'nameHindi nameEnglish slug');
  if (!donation) throw notFound('Donation not found.');
  res.json({ success: true, data: donation.toJSON() });
});

export const exportDonationsAdmin = asyncHandler(async (req, res) => {
  const { status = 'ALL', category = '', dateFrom = '', dateTo = '' } = req.query;
  const filter = {};
  if (status && status !== 'ALL') filter.paymentStatus = String(status).toUpperCase();
  Object.assign(filter, await buildCategoryFilter(category));
  if (dateFrom || dateTo) {
    filter.createdAt = {};
    if (dateFrom) filter.createdAt.$gte = new Date(dateFrom);
    if (dateTo) filter.createdAt.$lte = new Date(dateTo);
  }

  const donations = await Donation.find(filter).sort({ createdAt: -1 }).lean();

  const headers = ['Donation Reference', 'Donor Name', 'Email', 'Mobile', 'Category', 'Amount', 'Payment Status', 'Receipt Number', 'Date'];
  const rows = donations.map((d) => [
    d.donationReference,
    `${d.donor.firstName || ''} ${d.donor.lastName || ''}`.trim(),
    d.donor.email || '',
    d.donor.mobile || '',
    (d.categorySnapshot?.nameEnglish || d.categorySnapshot?.nameHindi || '—'),
    d.amount || 0,
    d.paymentStatus || '—',
    d.receiptNumber || '—',
    d.createdAt ? new Date(d.createdAt).toISOString() : '—',
  ]);

  const csv = [headers, ...rows].map((r) => r.map((f) => `"${String(f).replace(/"/g, '""')}"`).join(',')).join('\n');

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="donations-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
});

export const getDonationStatsAdmin = asyncHandler(async (_req, res) => {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  const [
    totalSuccessful,
    totalSuccessfulAmount,
    pendingAmount,
    failedAmount,
    todaysDonations,
    thisMonthDonations,
    categoryTotals,
    dateTotals,
  ] = await Promise.all([
    Donation.countDocuments({ paymentStatus: 'SUCCESS' }),
    Donation.aggregate([{ $match: { paymentStatus: 'SUCCESS' } }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
    Donation.aggregate([{ $match: { paymentStatus: 'PENDING' } }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
    Donation.aggregate([{ $match: { paymentStatus: { $in: ['FAILED', 'USER_DROPPED'] } } }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
    Donation.countDocuments({ paymentStatus: 'SUCCESS', paymentCompletedAt: { $gte: todayStart } }),
    Donation.countDocuments({ paymentStatus: 'SUCCESS', paymentCompletedAt: { $gte: monthStart } }),
    Donation.aggregate([
      { $match: { paymentStatus: 'SUCCESS' } },
      { $group: { _id: '$categorySnapshot.nameEnglish', total: { $sum: '$amount' }, count: { $sum: 1 } } },
      { $sort: { total: -1 } },
    ]),
    Donation.aggregate([
      { $match: { paymentStatus: 'SUCCESS' } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$paymentCompletedAt' } }, total: { $sum: '$amount' }, count: { $sum: 1 } } },
      { $sort: { _id: -1 } },
    ]),
  ]);

  res.json({
    success: true,
    data: {
      totalSuccessfulDonations: totalSuccessful,
      totalSuccessfulAmount: totalSuccessfulAmount[0]?.total || 0,
      pendingDonationAmount: pendingAmount[0]?.total || 0,
      failedDonationAmount: failedAmount[0]?.total || 0,
      todaysDonations,
      thisMonthDonations,
      categoryWiseTotals: categoryTotals.map((c) => ({ category: c._id || 'Unknown', total: c.total, count: c.count })),
      dateWiseTotals: dateTotals.map((d) => ({ date: d._id, total: d.total, count: d.count })),
    },
  });
});
