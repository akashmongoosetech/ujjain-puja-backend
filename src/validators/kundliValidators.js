import { body, param, query } from 'express-validator';
import {
  KUNDLI_PAYMENT_STATUSES,
  KUNDLI_REQUEST_STATUSES,
} from '../services/kundliRules.js';

export const kundliIdParamValidator = [
  param('id')
    .trim()
    .notEmpty()
    .withMessage('Request ID is required.')
    .custom((val) => /^[0-9a-fA-F]{24}$/.test(val) || /^KND-\d{4}-[A-Z0-9]{6}$/i.test(val))
    .withMessage('Invalid Kundli request ID format.'),
];

export const kundliRequestIdParamValidator = [
  param('requestId')
    .trim()
    .notEmpty()
    .withMessage('Request ID is required.')
    .custom((val) => /^[0-9a-fA-F]{24}$/.test(val) || /^KND-\d{4}-[A-Z0-9]{6}$/i.test(val))
    .withMessage('Invalid Kundli request ID format.'),
];

export const createKundliRequestValidator = [
  body('firstName')
    .trim()
    .notEmpty()
    .withMessage('First name is required.')
    .isLength({ min: 1, max: 80 })
    .withMessage('First name must be under 80 characters.'),
  body('lastName')
    .trim()
    .notEmpty()
    .withMessage('Last name is required.')
    .isLength({ min: 1, max: 80 })
    .withMessage('Last name must be under 80 characters.'),
  body('dateOfBirth')
    .trim()
    .notEmpty()
    .withMessage('Date of birth is required.')
    .matches(/^\d{4}-\d{2}-\d{2}$/)
    .withMessage('Date of birth must use YYYY-MM-DD format.'),
  body('birthTime')
    .trim()
    .notEmpty()
    .withMessage('Time of birth is required.')
    .matches(/^(0[1-9]|1[0-2]):[0-5]\d$/)
    .withMessage('Time of birth must use 12-hour HH:MM format (01:00 to 12:59).'),
  body('birthTimePeriod')
    .trim()
    .toUpperCase()
    .isIn(['AM', 'PM'])
    .withMessage('Please select AM or PM.'),
  body('placeOfBirth')
    .trim()
    .notEmpty()
    .withMessage('Place of birth is required.')
    .isLength({ min: 2, max: 180 })
    .withMessage('Place of birth must be between 2 and 180 characters.'),
  body('additionalQuestion')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ max: 1500 })
    .withMessage('Additional question must be under 1500 characters.'),
];

export const adminListKundliQueryValidator = [
  query('requestStatus')
    .optional()
    .custom((val) => val === 'ALL' || KUNDLI_REQUEST_STATUSES.includes(String(val).toUpperCase()))
    .withMessage('Invalid request status filter.'),
  query('paymentStatus')
    .optional()
    .custom((val) => val === 'ALL' || KUNDLI_PAYMENT_STATUSES.includes(String(val).toUpperCase()))
    .withMessage('Invalid payment status filter.'),
  query('page').optional().isInt({ min: 1, max: 10000 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('sort').optional().isIn(['newest', 'oldest', 'amount_desc', 'amount_asc']),
];

export const updateKundliStatusValidator = [
  body('status')
    .trim()
    .toUpperCase()
    .isIn(KUNDLI_REQUEST_STATUSES)
    .withMessage('Please select a valid request status.'),
  body('note')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ max: 500 })
    .withMessage('Status note must be under 500 characters.'),
];

export const updateKundliNotesValidator = [
  body('adminNotes')
    .isString()
    .withMessage('Admin notes must be text.')
    .trim()
    .isLength({ max: 3000 })
    .withMessage('Admin notes must be under 3000 characters.'),
];

export const updateKundliDeliveryValidator = [
  body('deliveryMessage')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ max: 1200 })
    .withMessage('Delivery message must be under 1200 characters.'),
  body('deliveryUrl')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ max: 1000 })
    .withMessage('Delivery URL must be under 1000 characters.'),
  body('markDelivered').optional().isBoolean().toBoolean(),
];

export const updateKundliSettingsValidator = [
  body('enabled').optional().isBoolean().toBoolean(),
  body('priceInr')
    .optional()
    .isFloat({ min: 1, max: 100000 })
    .withMessage('Price must be between ₹1 and ₹1,00,000.')
    .toFloat(),
  body('heroHeading').optional().trim().isLength({ min: 3, max: 140 }),
  body('heroSubheading').optional().trim().isLength({ max: 180 }),
  body('heroDescription').optional().trim().isLength({ max: 600 }),
  body('ctaText').optional().trim().isLength({ min: 2, max: 60 }),
  body('expectedDeliveryMessage').optional().trim().isLength({ max: 500 }),
  body('supportPhone').optional().trim().isLength({ max: 40 }),
  body('supportEmail')
    .optional({ values: 'falsy' })
    .trim()
    .isEmail()
    .withMessage('Enter a valid support email address.'),
  body('serviceDescription').optional().trim().isLength({ max: 1000 }),
];
