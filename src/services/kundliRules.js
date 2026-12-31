import crypto from 'crypto';
import { validateExternalHttpUrl } from '../utils/mediaUrl.js';

export const KUNDLI_PAYMENT_STATUSES = [
  'PENDING',
  'PAID',
  'FAILED',
  'CANCELLED',
  'REFUNDED',
];

export const KUNDLI_REQUEST_STATUSES = [
  'PENDING_PAYMENT',
  'NEW',
  'PROCESSING',
  'COMPLETED',
  'DELIVERED',
  'CANCELLED',
];

export const KUNDLI_ALLOWED_TRANSITIONS = {
  PENDING_PAYMENT: ['CANCELLED'],
  NEW: ['PROCESSING', 'CANCELLED'],
  PROCESSING: ['COMPLETED', 'CANCELLED'],
  COMPLETED: ['DELIVERED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
};

const PAID_REQUIRED_TARGET_STATUSES = ['NEW', 'PROCESSING', 'COMPLETED', 'DELIVERED'];

export function generateKundliRequestCode(date = new Date()) {
  const year = date.getUTCFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `KND-${year}-${suffix}`;
}

export function sanitizePlainText(value = '', maxLen = 1500) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLen);
}

/**
 * Strictly validates YYYY-MM-DD birth dates without timezone conversion errors.
 * Blocks invalid calendar dates (e.g. 2020-02-30), future dates, and years before 1900.
 */
export function validateBirthDate(rawDateStr, nowDate = new Date()) {
  const str = String(rawDateStr ?? '').trim();
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return { valid: false, reason: 'Please select a valid date of birth (YYYY-MM-DD).' };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1900) {
    return { valid: false, reason: 'Date of birth cannot be earlier than the year 1900.' };
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return { valid: false, reason: 'Please enter a valid calendar date of birth.' };
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    return { valid: false, reason: 'Please enter a valid calendar date of birth.' };
  }

  // Compare strictly by calendar date string (UTC) so birth date never shifts due to server TZ
  const todayStr = `${nowDate.getUTCFullYear()}-${String(nowDate.getUTCMonth() + 1).padStart(2, '0')}-${String(nowDate.getUTCDate()).padStart(2, '0')}`;
  if (str > todayStr) {
    return { valid: false, reason: 'Date of birth cannot be in the future.' };
  }

  return { valid: true, dateString: str, sortDate: utcDate };
}

/**
 * Strictly validates 12-hour birth time (01:00 to 12:59) and AM/PM period.
 */
export function validateBirthTime12Hour(rawTime, rawPeriod) {
  const timeStr = String(rawTime ?? '').trim();
  const period = String(rawPeriod ?? '').trim().toUpperCase();

  if (!/^(0[1-9]|1[0-2]):[0-5]\d$/.test(timeStr)) {
    return {
      valid: false,
      reason: 'Please enter a valid 12-hour birth time in HH:MM format (01:00 to 12:59).',
    };
  }
  if (period !== 'AM' && period !== 'PM') {
    return { valid: false, reason: 'Please select AM or PM for your birth time.' };
  }

  return { valid: true, birthTime: timeStr, birthTimePeriod: period };
}

export function validateDeliveryUrl(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return { valid: true, url: '' };
  const check = validateExternalHttpUrl(trimmed);
  if (!check.valid) {
    return { valid: false, url: '', reason: check.reason || 'Invalid delivery URL.' };
  }
  return { valid: true, url: check.url };
}

/**
 * Enforces workflow rules for Admin status changes:
 * - Unpaid requests cannot enter NEW, PROCESSING, COMPLETED, or DELIVERED.
 * - Normal fulfillment order: NEW -> PROCESSING -> COMPLETED -> DELIVERED.
 * - CANCELLED is permitted from non-terminal states.
 */
export function canTransitionKundliStatus(currentStatus, nextStatus, paymentStatus) {
  const from = String(currentStatus || '').toUpperCase();
  const to = String(nextStatus || '').toUpperCase();
  const pay = String(paymentStatus || '').toUpperCase();

  if (!KUNDLI_REQUEST_STATUSES.includes(to)) {
    return { ok: false, code: 'INVALID_STATUS', message: `Invalid status "${to}".` };
  }
  if (from === to) {
    return { ok: false, code: 'UNCHANGED_STATUS', message: `Request is already in ${to} status.` };
  }
  if (PAID_REQUIRED_TARGET_STATUSES.includes(to) && pay !== 'PAID') {
    return {
      ok: false,
      code: 'PAYMENT_REQUIRED',
      message: `Unpaid requests (${pay}) cannot move to ${to}. Verified Cashfree payment is required first.`,
    };
  }

  const allowed = KUNDLI_ALLOWED_TRANSITIONS[from] || [];
  if (!allowed.includes(to)) {
    return {
      ok: false,
      code: 'INVALID_TRANSITION',
      message: `Cannot change status from ${from} directly to ${to}. Allowed next step: ${allowed.join(', ') || 'none'}.`,
    };
  }

  return { ok: true };
}

export function canRetryKundliPayment(requestDoc) {
  if (!requestDoc) {
    return { ok: false, code: 'NOT_FOUND', message: 'Kundli request not found.' };
  }
  if (requestDoc.paymentStatus === 'PAID') {
    return { ok: false, code: 'ALREADY_PAID', message: 'This Kundli request has already been paid.' };
  }
  if (requestDoc.requestStatus === 'CANCELLED') {
    return {
      ok: false,
      code: 'REQUEST_CANCELLED',
      message: 'Payment cannot be retried for a cancelled request.',
    };
  }
  return { ok: true };
}

/**
 * Formats a KundliRequest strictly for the owning USER:
 * - Never exposes adminNotes, assignedAdmin, webhookEvents, or raw session tokens.
 * - Exposes deliveryUrl and deliveryMessage strictly when requestStatus === 'DELIVERED'.
 */
export function formatUserSafeKundliRequest(doc) {
  const obj = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  const isDelivered = obj.requestStatus === 'DELIVERED';

  return {
    id: obj.id || (obj._id ? String(obj._id) : ''),
    requestId: obj.requestId,
    firstName: obj.firstName,
    lastName: obj.lastName,
    dateOfBirth: obj.dateOfBirth,
    birthTime: obj.birthTime,
    birthTimePeriod: obj.birthTimePeriod,
    placeOfBirth: obj.placeOfBirth,
    additionalQuestion: obj.additionalQuestion || '',
    amount: obj.amount,
    currency: obj.currency || 'INR',
    paymentStatus: obj.paymentStatus,
    requestStatus: obj.requestStatus,
    paymentOrderId: obj.paymentOrderId || '',
    paymentReference: obj.paymentReference || '',
    paymentMethod: obj.paymentMethod || 'CASHFREE',
    paymentChannel: obj.paymentChannel || '',
    lastFailureReason: obj.paymentStatus === 'PAID' ? '' : obj.lastFailureReason || '',
    paidAt: obj.paidAt || null,
    processingAt: obj.processingAt || null,
    completedAt: obj.completedAt || null,
    deliveredAt: obj.deliveredAt || null,
    deliveryMessage: isDelivered ? obj.deliveryMessage || '' : '',
    deliveryUrl: isDelivered ? obj.deliveryUrl || '' : '',
    statusHistory: Array.isArray(obj.statusHistory)
      ? obj.statusHistory.map((h) => ({
          oldStatus: h.oldStatus,
          newStatus: h.newStatus,
          updatedAt: h.updatedAt,
          note: h.note || '',
        }))
      : [],
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
}
