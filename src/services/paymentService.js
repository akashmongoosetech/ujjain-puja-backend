import crypto from 'crypto';
import { env } from '../config/env.js';
import { ApiError, badRequest } from '../utils/ApiError.js';
import { amountsMatch } from './paymentRules.js';

const SANDBOX_BASE_URL = 'https://sandbox.cashfree.com/pg';
const PRODUCTION_BASE_URL = 'https://api.cashfree.com/pg';
const MAX_WEBHOOK_AGE_MS = 2 * 60 * 1000; // 2 minutes replay protection window (reduced from 5min for security)

export function getCashfreeBaseUrl() {
  return env.cashfreeEnvironment === 'PRODUCTION' ? PRODUCTION_BASE_URL : SANDBOX_BASE_URL;
}

export function getCashfreeCheckoutMode() {
  return env.cashfreeEnvironment === 'PRODUCTION' ? 'production' : 'sandbox';
}

export function isCashfreeConfigured() {
  return Boolean(env.cashfreeAppId && env.cashfreeSecretKey);
}

export function getCashfreeHeaders() {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'x-api-version': env.cashfreeApiVersion || '2025-01-01',
    'x-client-id': env.cashfreeAppId,
    'x-client-secret': env.cashfreeSecretKey,
  };
}

export function generateCashfreeOrderId(bookingCode, attemptNumber = 1) {
  const safeCode = String(bookingCode || 'UJP')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 20);
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `CF_${safeCode}_A${attemptNumber}_${rand}`.slice(0, 45);
}

export function normalizeIndianPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length >= 10) return digits.slice(-10);
  return '9999999999';
}

export function extractSafePaymentMetadata(cfPayment = {}, cfOrder = {}) {
  const methodGroup = String(cfPayment.payment_group || '').toLowerCase();
  let methodSummary = methodGroup || 'cashfree';
  const pm = cfPayment.payment_method;
  if (pm && typeof pm === 'object') {
    if (pm.upi?.channel) methodSummary = `upi (${pm.upi.channel})`;
    else if (pm.card?.card_network) methodSummary = `card (${pm.card.card_network})`;
    else if (pm.netbanking?.netbanking_bank_name) methodSummary = `netbanking (${pm.netbanking.netbanking_bank_name})`;
    else if (pm.app?.provider) methodSummary = `wallet (${pm.app.provider})`;
  }

  // Strictly exclude card numbers, CVVs, UPI PINs, tokens, or raw sensitive objects
  return {
    cfOrderId: cfOrder.cf_order_id ? String(cfOrder.cf_order_id) : undefined,
    orderStatus: cfOrder.order_status ? String(cfOrder.order_status) : undefined,
    paymentGroup: methodGroup || undefined,
    paymentChannelSummary: methodSummary,
    paymentMessage: cfPayment.payment_message ? String(cfPayment.payment_message).slice(0, 240) : undefined,
    paymentTime: cfPayment.payment_time ? String(cfPayment.payment_time) : undefined,
    bankReference: cfPayment.bank_reference ? String(cfPayment.bank_reference) : undefined,
  };
}

/**
 * Creates a real Cashfree PG order on the configured Sandbox/Production API.
 * Throws if server credentials are missing — never fabricates mock payment success.
 */
export async function createCashfreeOrder({
  orderId,
  amount,
  currency = 'INR',
  customer,
  bookingCode,
  pujaMode,
  returnUrl,
  notifyUrl,
}) {
  if (!isCashfreeConfigured()) {
    throw badRequest(
      'Cashfree payment gateway credentials (CASHFREE_APP_ID / CASHFREE_SECRET_KEY) are not configured on the server.',
      'PAYMENT_GATEWAY_NOT_CONFIGURED'
    );
  }

  const orderAmount = Number(Number(amount).toFixed(2));
  if (!Number.isFinite(orderAmount) || orderAmount <= 0) {
    throw badRequest('Invalid payable order amount.', 'INVALID_ORDER_AMOUNT');
  }

  const payload = {
    order_id: orderId,
    order_amount: orderAmount,
    order_currency: currency,
    customer_details: {
      customer_id: String(customer.id || 'user').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 45),
      customer_name: String(customer.name || 'Devotee').trim().slice(0, 90),
      customer_email: String(customer.email || '').trim().slice(0, 100),
      customer_phone: normalizeIndianPhone(customer.phone),
    },
    order_meta: {
      return_url: returnUrl,
      notify_url: notifyUrl,
    },
    order_note: `Ujjain Puja booking ${bookingCode} (${pujaMode})`.slice(0, 180),
    order_tags: {
      booking_id: String(bookingCode).slice(0, 60),
      puja_mode: String(pujaMode).slice(0, 20),
    },
  };

  const response = await fetch(`${getCashfreeBaseUrl()}/orders`, {
    method: 'POST',
    headers: getCashfreeHeaders(),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.payment_session_id) {
    const errMsg = data?.message || response.statusText || 'Cashfree order creation rejected.';
    const cashfreeCode = data?.code || 'UNKNOWN';

    // Diagnostic logging (never log actual credentials, tokens, or customer PII)
    console.error('[CASHFREE_ORDER_FAILED]', {
      environment: env.cashfreeEnvironment,
      baseUrl: getCashfreeBaseUrl(),
      apiVersion: env.cashfreeApiVersion,
      appIdConfigured: Boolean(env.cashfreeAppId),
      secretKeyConfigured: Boolean(env.cashfreeSecretKey),
      cashfreeStatusCode: response.status,
      cashfreeErrorCode: cashfreeCode,
      cashfreeErrorMessage: errMsg,
    });

    // Preserve Cashfree's HTTP status code; map auth/server errors to 502 Bad Gateway
    // since those are upstream or server-config issues, not client request errors.
    let httpStatusCode = response.status;
    if (httpStatusCode === 401 || httpStatusCode >= 500 || httpStatusCode === 0) {
      httpStatusCode = 502;
    }

    throw new ApiError(
      httpStatusCode,
      `Cashfree error: ${errMsg}`,
      'CASHFREE_ORDER_FAILED',
      {
        cashfreeStatusCode: response.status,
        cashfreeErrorCode: cashfreeCode,
        environment: env.cashfreeEnvironment,
      }
    );
  }

  return data;
}

export async function fetchCashfreeOrder(orderId) {
  if (!isCashfreeConfigured()) {
    throw badRequest(
      'Cashfree credentials are not configured on the server.',
      'PAYMENT_GATEWAY_NOT_CONFIGURED'
    );
  }
  const response = await fetch(
    `${getCashfreeBaseUrl()}/orders/${encodeURIComponent(orderId)}`,
    {
      method: 'GET',
      headers: getCashfreeHeaders(),
      signal: AbortSignal.timeout(15000),
    }
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw badRequest(
      `Unable to verify Cashfree order status: ${data?.message || response.statusText}`,
      'CASHFREE_VERIFY_FAILED'
    );
  }
  return data;
}

export async function fetchCashfreeOrderPayments(orderId) {
  if (!isCashfreeConfigured()) {
    throw badRequest(
      'Cashfree credentials are not configured on the server.',
      'PAYMENT_GATEWAY_NOT_CONFIGURED'
    );
  }
  const response = await fetch(
    `${getCashfreeBaseUrl()}/orders/${encodeURIComponent(orderId)}/payments`,
    {
      method: 'GET',
      headers: getCashfreeHeaders(),
      signal: AbortSignal.timeout(15000),
    }
  );
  const data = await response.json().catch(() => []);
  if (!response.ok) {
    throw badRequest(
      `Unable to fetch Cashfree payment attempts: ${data?.message || response.statusText}`,
      'CASHFREE_PAYMENTS_FETCH_FAILED'
    );
  }
  return Array.isArray(data) ? data : [];
}

/**
 * Verifies Cashfree webhook HMAC-SHA256 signature over (timestamp + rawBody) in Base64,
 * using timingSafeEqual and a 5-minute timestamp replay window.
 */
export function verifyCashfreeWebhookSignature({
  rawBody,
  timestampHeader,
  signatureHeader,
  secretOverride,
  nowMs = Date.now(),
  skipTimestampCheck = false,
}) {
  const secret = secretOverride ?? (env.cashfreeWebhookSecret || env.cashfreeSecretKey);
  if (!secret || !rawBody || !timestampHeader || !signatureHeader) {
    return { valid: false, reason: 'MISSING_SIGNATURE_HEADERS_OR_SECRET' };
  }

  const ts = Number(timestampHeader);
  if (!skipTimestampCheck) {
    if (!Number.isFinite(ts) || Math.abs(nowMs - ts) > MAX_WEBHOOK_AGE_MS) {
      return { valid: false, reason: 'STALE_WEBHOOK_TIMESTAMP' };
    }
  }

  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody);
  const signedPayload = `${String(timestampHeader)}${bodyStr}`;
  const expectedBase64 = crypto
    .createHmac('sha256', secret)
    .update(signedPayload)
    .digest('base64');

  const a = Buffer.from(expectedBase64, 'utf8');
  const b = Buffer.from(String(signatureHeader).trim(), 'utf8');
  if (a.length !== b.length) {
    return { valid: false, reason: 'SIGNATURE_MISMATCH' };
  }
  const ok = crypto.timingSafeEqual(a, b);
  return { valid: ok, reason: ok ? 'OK' : 'SIGNATURE_MISMATCH' };
}

/**
 * Resolves authoritative payment status from Cashfree order + payment attempts responses.
 * Strictly validates exact INR amount match before returning PAID.
 */
export function resolvePaymentOutcomeFromCashfree({
  expectedAmount,
  expectedCurrency = 'INR',
  cfOrder,
  cfPayments = [],
}) {
  const currency = String(cfOrder?.order_currency || expectedCurrency).toUpperCase();
  const orderStatus = String(cfOrder?.order_status || '').toUpperCase();
  const sorted = [...cfPayments].sort((a, b) => {
    const tA = new Date(a?.payment_time || 0).getTime();
    const tB = new Date(b?.payment_time || 0).getTime();
    return tB - tA;
  });

  const successAttempt = sorted.find(
    (p) => String(p?.payment_status || '').toUpperCase() === 'SUCCESS'
  );
  const latestAttempt = successAttempt || sorted[0] || null;

  if (currency !== expectedCurrency.toUpperCase()) {
    return {
      status: 'FAILED',
      reason: `Currency mismatch: expected ${expectedCurrency}, received ${currency}.`,
      cfPayment: latestAttempt,
      amountMismatch: true,
    };
  }

  if (orderStatus === 'PAID' || successAttempt) {
    const observedAmount = successAttempt?.payment_amount ?? cfOrder?.order_amount;
    if (!amountsMatch(expectedAmount, observedAmount)) {
      return {
        status: 'FAILED',
        reason: `Amount mismatch: expected ₹${expectedAmount}, received ₹${observedAmount}.`,
        cfPayment: latestAttempt,
        amountMismatch: true,
      };
    }
    return {
      status: 'PAID',
      reason: '',
      cfPayment: successAttempt || latestAttempt,
      amountMismatch: false,
    };
  }

  const latestStatus = String(latestAttempt?.payment_status || '').toUpperCase();
  if (latestStatus === 'USER_DROPPED' || latestStatus === 'CANCELLED' || orderStatus === 'TERMINATED') {
    return {
      status: 'CANCELLED',
      reason: latestAttempt?.payment_message || 'Checkout was cancelled by the user.',
      cfPayment: latestAttempt,
      amountMismatch: false,
    };
  }

  if (latestStatus === 'FAILED' || orderStatus === 'EXPIRED') {
    return {
      status: 'FAILED',
      reason: latestAttempt?.payment_message || `Payment failed (${orderStatus || latestStatus}).`,
      cfPayment: latestAttempt,
      amountMismatch: false,
    };
  }

  return {
    status: 'PENDING',
    reason: latestAttempt?.payment_message || 'Payment is awaiting confirmation from Cashfree.',
    cfPayment: latestAttempt,
    amountMismatch: false,
  };
}
