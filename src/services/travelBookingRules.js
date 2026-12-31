import crypto from 'crypto';

export const LOCAL_TAXI_SERVICE_TYPES = [
  'UJJAIN_DARSHAN',
  'NALKHEDA_DARSHAN',
  'OMKARESHWAR_DARSHAN',
  'INDORE_VISITING',
];

export const TRAVEL_BOOKING_STATUSES = [
  'PENDING',
  'CONTACTED',
  'CONFIRMED',
  'COMPLETED',
  'CANCELLED',
];

export const PREFERRED_CONTACT_METHODS = ['CALL', 'WHATSAPP'];

export const CAB_PREFERENCES = ['ANY', 'HATCHBACK', 'SEDAN', 'SUV', 'TEMPO_TRAVELLER'];

export const POPULAR_HUB_CITIES = ['Ujjain', 'Indore', 'Nalkheda', 'Omkareshwar'];

export const TRAVEL_ALLOWED_TRANSITIONS = {
  PENDING: ['CONTACTED', 'CONFIRMED', 'CANCELLED'],
  CONTACTED: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export const LOCAL_TAXI_SERVICE_LABELS = {
  UJJAIN_DARSHAN: 'Ujjain Darshan Taxi',
  NALKHEDA_DARSHAN: 'Nalkheda Darshan Taxi',
  OMKARESHWAR_DARSHAN: 'Omkareshwar Darshan Taxi',
  INDORE_VISITING: 'Indore Visiting Taxi',
};

export function generateTravelReference(prefix = 'TXI', date = new Date()) {
  const cleanPrefix = prefix === 'CAB' ? 'CAB' : 'TXI';
  const year = date.getUTCFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${cleanPrefix}-${year}-${suffix}`;
}

export function sanitizePlainText(value = '', maxLen = 1500) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function escapeRegex(raw = '') {
  return String(raw ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeMobileNumber(raw = '') {
  const digits = String(raw ?? '').replace(/[^\d]/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return digits;
  }
  return '';
}

export function isValidEmail(raw = '') {
  const str = String(raw ?? '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(str) && str.length <= 180;
}

/**
 * Validates literal YYYY-MM-DD calendar date without UTC/local timezone shifts.
 * Rejects invalid dates (e.g. Feb 30) and past dates.
 */
export function validateTravelDate(rawDateStr, nowDate = new Date()) {
  const str = String(rawDateStr ?? '').trim();
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return { valid: false, reason: 'Please select a valid travel date (YYYY-MM-DD).' };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return { valid: false, reason: 'Please enter a valid calendar date.' };
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    return { valid: false, reason: 'Please enter a valid calendar date.' };
  }

  const todayStr = `${nowDate.getUTCFullYear()}-${String(nowDate.getUTCMonth() + 1).padStart(2, '0')}-${String(nowDate.getUTCDate()).padStart(2, '0')}`;
  if (str < todayStr) {
    return { valid: false, reason: 'Travel date cannot be in the past.' };
  }

  return { valid: true, dateString: str, sortDate: utcDate };
}

/**
 * Validates pickup time in HH:MM (24-hour) format (standard HTML time input).
 */
export function validatePickupTime(rawTime) {
  const str = String(rawTime ?? '').trim();
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(str)) {
    return { valid: true, time: str };
  }
  return { valid: false, reason: 'Please enter a valid pickup time in HH:MM format.' };
}

export function validateRouteCities(pickupCity, dropCity) {
  const from = sanitizePlainText(pickupCity, 120);
  const to = sanitizePlainText(dropCity, 120);
  if (from.length < 2) {
    return { valid: false, reason: 'Please enter or select a valid pickup city or location.' };
  }
  if (to.length < 2) {
    return { valid: false, reason: 'Please enter or select a valid drop city or location.' };
  }
  if (from.toLowerCase() === to.toLowerCase()) {
    return {
      valid: false,
      reason: 'Pickup and drop locations cannot be identical for a long-distance cab.',
    };
  }
  return { valid: true, pickupCity: from, dropCity: to };
}

export function validateReturnDate(returnRequired, journeyDateStr, returnDateStr, nowDate = new Date()) {
  if (!returnRequired) {
    return { valid: true, dateString: '', sortDate: null };
  }
  const check = validateTravelDate(returnDateStr, nowDate);
  if (!check.valid) {
    return { valid: false, reason: 'Please select a valid return journey date.' };
  }
  if (journeyDateStr && check.dateString < journeyDateStr) {
    return { valid: false, reason: 'Return date cannot be earlier than the journey date.' };
  }
  return { valid: true, dateString: check.dateString, sortDate: check.sortDate };
}

export function canTransitionTravelStatus(currentStatus, nextStatus) {
  const from = String(currentStatus || '').toUpperCase();
  const to = String(nextStatus || '').toUpperCase();

  if (!TRAVEL_BOOKING_STATUSES.includes(to)) {
    return { ok: false, code: 'INVALID_STATUS', message: `Invalid booking status "${to}".` };
  }
  if (from === to) {
    return { ok: false, code: 'UNCHANGED_STATUS', message: `Booking is already in ${to} status.` };
  }
  const allowed = TRAVEL_ALLOWED_TRANSITIONS[from] || [];
  if (!allowed.includes(to)) {
    return {
      ok: false,
      code: 'INVALID_TRANSITION',
      message: `Cannot change status from ${from} to ${to}. Allowed: ${allowed.join(', ') || 'none'}.`,
    };
  }
  return { ok: true };
}

/**
 * Strips private adminNotes, admin ObjectIds, and internal status notes for owning USER responses.
 */
export function formatUserSafeLocalTaxiBooking(doc) {
  const obj = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  return {
    id: obj.id || (obj._id ? String(obj._id) : ''),
    bookingReference: obj.bookingReference,
    serviceType: obj.serviceType,
    fullName: obj.fullName,
    mobileNumber: obj.mobileNumber,
    email: obj.email,
    pickupLocation: obj.pickupLocation,
    destination: obj.destination,
    travelDate: obj.travelDate,
    pickupTime: obj.pickupTime,
    passengerCount: obj.passengerCount,
    numberOfDays: obj.numberOfDays || 1,
    additionalRequirements: obj.additionalRequirements || '',
    preferredContactMethod: obj.preferredContactMethod || 'CALL',
    bookingStatus: obj.bookingStatus,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
}

export function formatUserSafeCabBooking(doc) {
  const obj = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  return {
    id: obj.id || (obj._id ? String(obj._id) : ''),
    bookingReference: obj.bookingReference,
    fullName: obj.fullName,
    mobileNumber: obj.mobileNumber,
    email: obj.email,
    pickupCity: obj.pickupCity,
    dropCity: obj.dropCity,
    pickupAddress: obj.pickupAddress,
    dropAddress: obj.dropAddress,
    journeyDate: obj.journeyDate,
    pickupTime: obj.pickupTime,
    returnJourneyRequired: Boolean(obj.returnJourneyRequired),
    returnDate: obj.returnJourneyRequired ? obj.returnDate || '' : '',
    passengerCount: obj.passengerCount,
    luggageDetails: obj.luggageDetails || '',
    cabPreference: obj.cabPreference || 'ANY',
    additionalRequirements: obj.additionalRequirements || '',
    preferredContactMethod: obj.preferredContactMethod || 'CALL',
    bookingStatus: obj.bookingStatus,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
}
