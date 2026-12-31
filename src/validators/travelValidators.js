import { body, param, query } from 'express-validator';
import {
  CAB_PREFERENCES,
  LOCAL_TAXI_SERVICE_TYPES,
  PREFERRED_CONTACT_METHODS,
  TRAVEL_BOOKING_STATUSES,
} from '../services/travelBookingRules.js';

export const travelIdParamValidator = [
  param('id').isMongoId().withMessage('Invalid booking ID.'),
];

export const createLocalTaxiValidator = [
  body('serviceType')
    .isIn(LOCAL_TAXI_SERVICE_TYPES)
    .withMessage('Select a valid local sightseeing taxi service.'),
  body('fullName')
    .trim()
    .isLength({ min: 2, max: 120 })
    .withMessage('Full name must be between 2 and 120 characters.'),
  body('mobileNumber')
    .trim()
    .isLength({ min: 10, max: 16 })
    .withMessage('Enter a valid 10-digit Indian mobile number.'),
  body('email')
    .trim()
    .isEmail()
    .withMessage('Enter a valid email address.')
    .normalizeEmail(),
  body('pickupLocation')
    .trim()
    .isLength({ min: 3, max: 240 })
    .withMessage('Enter a pickup location (at least 3 characters).'),
  body('destination')
    .trim()
    .isLength({ min: 2, max: 200 })
    .withMessage('Enter a valid sightseeing destination.'),
  body('travelDate')
    .trim()
    .matches(/^\d{4}-\d{2}-\d{2}$/)
    .withMessage('Select a valid travel date (YYYY-MM-DD).'),
  body('pickupTime')
    .trim()
    .matches(/^([01]\d|2[0-3]):[0-5]\d$/)
    .withMessage('Select a valid pickup time (HH:MM).'),
  body('passengerCount')
    .isInt({ min: 1, max: 25 })
    .withMessage('Passengers must be between 1 and 25.')
    .toInt(),
  body('numberOfDays')
    .optional()
    .isInt({ min: 1, max: 30 })
    .withMessage('Number of days must be between 1 and 30.')
    .toInt(),
  body('additionalRequirements')
    .optional()
    .trim()
    .isLength({ max: 1500 })
    .withMessage('Additional requirements cannot exceed 1500 characters.'),
  body('preferredContactMethod')
    .optional()
    .isIn(PREFERRED_CONTACT_METHODS)
    .withMessage('Choose Call or WhatsApp as preferred contact method.'),
];

export const createLongDistanceCabValidator = [
  body('fullName')
    .trim()
    .isLength({ min: 2, max: 120 })
    .withMessage('Full name must be between 2 and 120 characters.'),
  body('mobileNumber')
    .trim()
    .isLength({ min: 10, max: 16 })
    .withMessage('Enter a valid 10-digit Indian mobile number.'),
  body('email')
    .trim()
    .isEmail()
    .withMessage('Enter a valid email address.')
    .normalizeEmail(),
  body('pickupCity')
    .trim()
    .isLength({ min: 2, max: 120 })
    .withMessage('Enter a valid pickup city or location.'),
  body('dropCity')
    .trim()
    .isLength({ min: 2, max: 120 })
    .withMessage('Enter a valid drop city or location.'),
  body('pickupAddress')
    .trim()
    .isLength({ min: 5, max: 300 })
    .withMessage('Enter exact pickup address (at least 5 characters).'),
  body('dropAddress')
    .trim()
    .isLength({ min: 5, max: 300 })
    .withMessage('Enter exact drop address (at least 5 characters).'),
  body('journeyDate')
    .trim()
    .matches(/^\d{4}-\d{2}-\d{2}$/)
    .withMessage('Select a valid journey date (YYYY-MM-DD).'),
  body('pickupTime')
    .trim()
    .matches(/^([01]\d|2[0-3]):[0-5]\d$/)
    .withMessage('Select a valid pickup time (HH:MM).'),
  body('returnJourneyRequired')
    .optional()
    .isBoolean()
    .withMessage('Return journey flag must be true or false.')
    .toBoolean(),
  body('returnDate')
    .optional({ checkFalsy: true })
    .trim()
    .matches(/^\d{4}-\d{2}-\d{2}$/)
    .withMessage('Select a valid return date (YYYY-MM-DD).'),
  body('passengerCount')
    .isInt({ min: 1, max: 25 })
    .withMessage('Passengers must be between 1 and 25.')
    .toInt(),
  body('luggageDetails')
    .optional()
    .trim()
    .isLength({ max: 500 })
    .withMessage('Luggage details cannot exceed 500 characters.'),
  body('cabPreference')
    .optional()
    .isIn(CAB_PREFERENCES)
    .withMessage('Choose a valid cab preference.'),
  body('additionalRequirements')
    .optional()
    .trim()
    .isLength({ max: 1500 })
    .withMessage('Additional requirements cannot exceed 1500 characters.'),
  body('preferredContactMethod')
    .optional()
    .isIn(PREFERRED_CONTACT_METHODS)
    .withMessage('Choose Call or WhatsApp as preferred contact method.'),
];

export const updateTravelStatusValidator = [
  body('status')
    .isIn(TRAVEL_BOOKING_STATUSES)
    .withMessage('Select a valid booking status.'),
  body('note')
    .optional()
    .trim()
    .isLength({ max: 500 })
    .withMessage('Status note cannot exceed 500 characters.'),
];

export const updateTravelNotesValidator = [
  body('adminNotes')
    .isString()
    .withMessage('Admin notes must be text.')
    .isLength({ max: 2000 })
    .withMessage('Admin notes cannot exceed 2000 characters.'),
];

export const adminListTaxiQueryValidator = [
  query('search').optional().trim().isLength({ max: 120 }),
  query('serviceType').optional().isIn(['ALL', ...LOCAL_TAXI_SERVICE_TYPES]),
  query('bookingStatus').optional().isIn(['ALL', ...TRAVEL_BOOKING_STATUSES]),
  query('travelDate').optional().trim().matches(/^(\d{4}-\d{2}-\d{2})?$/),
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
];

export const adminListCabQueryValidator = [
  query('search').optional().trim().isLength({ max: 120 }),
  query('pickupCity').optional().trim().isLength({ max: 120 }),
  query('dropCity').optional().trim().isLength({ max: 120 }),
  query('bookingStatus').optional().isIn(['ALL', ...TRAVEL_BOOKING_STATUSES]),
  query('journeyDate').optional().trim().matches(/^(\d{4}-\d{2}-\d{2})?$/),
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
];
