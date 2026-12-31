export const BOOKING_CONFIRMED_OR_LATER = [
  'CONFIRMED',
  'PANDIT_ASSIGNED',
  'SCHEDULED',
  'IN_PROGRESS',
  'COMPLETED',
];

export const PAYMENT_STATUSES = [
  'PENDING',
  'PAID',
  'FAILED',
  'CANCELLED',
  'REFUNDED',
  'PAYMENT_DUE',
];

export const CASH_METHODS = ['CASH', 'CASH_AT_TEMPLE'];

export function normalizePaymentChoice(rawMethod, pujaMode) {
  const upper = String(rawMethod || '').trim().toUpperCase();
  if (upper === 'CASH' || upper === 'CASH_AT_TEMPLE') {
    return 'CASH';
  }
  if (upper === 'CASHFREE' || upper === 'ONLINE' || upper === 'UPI' || upper === 'CARD' || upper === 'NET_BANKING') {
    return 'CASHFREE';
  }
  // Safe default: Online Puja always defaults to CASHFREE; Offline defaults to CASHFREE unless explicitly CASH
  return pujaMode === 'ONLINE' ? 'CASHFREE' : 'CASHFREE';
}

export function isCashPaymentMethod(method) {
  return CASH_METHODS.includes(String(method || '').trim().toUpperCase());
}

/**
 * Enforces the mandatory Puja booking payment rules server-side:
 * - Online Puja + Cash  => REJECTED
 * - Online Puja + Cashfree => booking status PENDING_PAYMENT, paymentStatus PENDING
 * - Offline Puja + Cashfree => booking status PENDING_PAYMENT, paymentStatus PENDING
 * - Offline Puja + Cash => booking status PENDING (follows existing offline coordinator review policy),
 *                          paymentStatus PAYMENT_DUE
 */
export function evaluateBookingPaymentPolicy(pujaMode, rawPaymentMethod) {
  const mode = String(pujaMode || '').trim().toUpperCase();
  if (mode !== 'ONLINE' && mode !== 'OFFLINE') {
    return {
      ok: false,
      code: 'INVALID_PUJA_MODE',
      message: 'Puja mode must be ONLINE or OFFLINE.',
    };
  }

  const method = normalizePaymentChoice(rawPaymentMethod, mode);

  if (mode === 'ONLINE' && method === 'CASH') {
    return {
      ok: false,
      code: 'CASH_NOT_ALLOWED_FOR_ONLINE_PUJA',
      message: 'Cash payment is not allowed for Online Puja bookings. Please pay online using Cashfree.',
    };
  }

  if (method === 'CASH') {
    return {
      ok: true,
      pujaMode: mode,
      paymentMethod: 'CASH',
      gateway: 'cash',
      initialBookingStatus: 'PENDING',
      initialPaymentStatus: 'PAYMENT_DUE',
      requiresOnlineCheckout: false,
    };
  }

  return {
    ok: true,
    pujaMode: mode,
    paymentMethod: 'CASHFREE',
    gateway: 'cashfree',
    initialBookingStatus: 'PENDING_PAYMENT',
    initialPaymentStatus: 'PENDING',
    requiresOnlineCheckout: true,
  };
}

export function canTransitionOnlineBookingToConfirmed(booking) {
  if (!booking) return false;
  if (booking.pujaMode === 'ONLINE') {
    return booking.paymentStatus === 'PAID';
  }
  return true;
}

export function canAdminMarkCashReceived(payment, booking) {
  if (!payment) return { ok: false, message: 'Payment record not found.' };
  if (payment.gateway === 'cashfree' || payment.paymentMethod === 'CASHFREE') {
    return {
      ok: false,
      code: 'ONLINE_PAYMENT_MANUAL_OVERRIDE_FORBIDDEN',
      message:
        'Online Cashfree payments cannot be manually marked as paid. Status must be verified directly with Cashfree.',
    };
  }
  if (booking && booking.pujaMode === 'ONLINE') {
    return {
      ok: false,
      code: 'ONLINE_PUJA_CASH_FORBIDDEN',
      message: 'Cash receipt cannot be recorded for Online Puja bookings.',
    };
  }
  if (payment.status === 'PAID') {
    return { ok: false, code: 'ALREADY_PAID', message: 'Cash payment has already been marked as received.' };
  }
  if (payment.status === 'REFUNDED' || payment.status === 'CANCELLED') {
    return { ok: false, code: 'INVALID_STATE', message: `Cannot mark a ${payment.status} payment as received.` };
  }
  if (!isCashPaymentMethod(payment.paymentMethod) && payment.gateway !== 'cash') {
    return { ok: false, code: 'NOT_CASH_PAYMENT', message: 'Only offline cash payments can be marked as received.' };
  }
  return { ok: true };
}

export function canRetryPaymentForBooking(booking) {
  if (!booking) return { ok: false, message: 'Booking not found.' };
  if (booking.paymentStatus === 'PAID') {
    return { ok: false, code: 'ALREADY_PAID', message: 'This booking is already paid.' };
  }
  if (booking.status === 'CANCELLED' || booking.status === 'REJECTED' || booking.status === 'COMPLETED') {
    return { ok: false, code: 'BOOKING_CLOSED', message: `Payment cannot be retried for a ${booking.status} booking.` };
  }
  if (isCashPaymentMethod(booking.paymentMethod) && booking.pujaMode === 'OFFLINE') {
    return {
      ok: false,
      code: 'CASH_BOOKING_NO_GATEWAY',
      message: 'This Offline Puja booking is configured for Cash payment.',
    };
  }
  return { ok: true };
}

export function amountsMatch(expectedAmount, actualAmount) {
  const a = Number(expectedAmount);
  const b = Number(actualAmount);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Math.round(a * 100) === Math.round(b * 100);
}

export function isValidReturnOrigin(urlString, allowedOrigins = []) {
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (allowedOrigins.length === 0) return true;
    return allowedOrigins.includes(parsed.origin);
  } catch {
    return false;
  }
}
