import { body, param } from 'express-validator';

export const createOrderValidators = [
  body('bookingId').trim().notEmpty().withMessage('Booking ID is required.'),
  body('returnUrl').optional({ values: 'falsy' }).isURL({ require_tld: false }).withMessage('Invalid return URL.'),
];

export const orderIdParamValidators = [
  param('orderId').trim().matches(/^[a-zA-Z0-9_-]{4,60}$/).withMessage('Invalid order ID format.'),
];

export const paymentIdParamValidators = [
  param('paymentId').trim().matches(/^[a-zA-Z0-9_-]{4,60}$/).withMessage('Invalid payment ID format.'),
];

export const markCashReceivedValidators = [
  param('paymentId').trim().matches(/^[a-zA-Z0-9_-]{4,60}$/).withMessage('Invalid payment ID format.'),
  body('note').optional().isString().isLength({ max: 400 }).withMessage('Note must be 400 characters or fewer.'),
];
