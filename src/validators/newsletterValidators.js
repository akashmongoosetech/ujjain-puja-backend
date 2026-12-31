import { body, param, query } from 'express-validator';
import { NEWSLETTER_MESSAGES, NEWSLETTER_STATUSES, isValidNewsletterEmail } from '../services/newsletterRules.js';

export const subscribeNewsletterValidator = [
  body('email')
    .exists({ values: 'falsy' })
    .withMessage(NEWSLETTER_MESSAGES.EMPTY_EMAIL)
    .bail()
    .isString()
    .withMessage(NEWSLETTER_MESSAGES.INVALID_EMAIL)
    .bail()
    .trim()
    .notEmpty()
    .withMessage(NEWSLETTER_MESSAGES.EMPTY_EMAIL)
    .bail()
    .custom((val) => isValidNewsletterEmail(val))
    .withMessage(NEWSLETTER_MESSAGES.INVALID_EMAIL),
];

export const unsubscribeTokenValidator = [
  param('token')
    .isString()
    .matches(/^[a-f0-9]{64}$/i)
    .withMessage(NEWSLETTER_MESSAGES.INVALID_TOKEN),
];

export const unsubscribeBodyValidator = [
  body('token')
    .isString()
    .matches(/^[a-f0-9]{64}$/i)
    .withMessage(NEWSLETTER_MESSAGES.INVALID_TOKEN),
];

export const adminNewsletterListValidator = [
  query('search').optional().isString().isLength({ max: 120 }).withMessage('Search term is too long.'),
  query('status')
    .optional()
    .isString()
    .custom((v) => v === 'ALL' || NEWSLETTER_STATUSES.includes(String(v).toUpperCase()))
    .withMessage('Invalid status filter.'),
  query('page').optional().isInt({ min: 1, max: 10000 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
];

export const subscriberIdParamValidator = [
  param('id').isMongoId().withMessage('Invalid subscriber identifier.'),
];

export const adminUpdateSubscriberStatusValidator = [
  body('status')
    .isString()
    .custom((v) => NEWSLETTER_STATUSES.includes(String(v).toUpperCase()))
    .withMessage('Status must be ACTIVE or UNSUBSCRIBED.'),
];
