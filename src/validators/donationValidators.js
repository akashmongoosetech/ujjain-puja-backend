import { body, param, query } from 'express-validator';

const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;

// Accept absolute URLs and same-origin upload paths (e.g. /uploads/categories/x.jpg).
function isUrlOrUploadPath(value) {
  if (typeof value !== 'string') return false;
  if (value.startsWith('/uploads/')) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export const categoryValidators = [
  body('nameHindi').trim().isLength({ min: 2, max: 100 }).withMessage('Hindi category name is required (2–100 characters).'),
  body('nameEnglish').trim().isLength({ min: 2, max: 100 }).withMessage('English category name is required (2–100 characters).'),
  // Slug is optional on create: the controller slugifies nameEnglish when omitted.
  body('slug').optional({ values: 'falsy' }).trim().isLength({ min: 2, max: 60 }).withMessage('Slug must be 2–60 characters.').matches(/^[a-z0-9-]+$/).withMessage('Slug must use lowercase letters, numbers, and hyphens only.'),
  body('descriptionHindi').optional().trim().isLength({ max: 1000 }).withMessage('Hindi description must be 1000 characters or fewer.'),
  body('descriptionEnglish').optional().trim().isLength({ max: 1000 }).withMessage('English description must be 1000 characters or fewer.'),
  body('purpose').optional().trim().isLength({ max: 2000 }).withMessage('Purpose must be 2000 characters or fewer.'),
  body('image').optional({ values: 'falsy' }).custom((value) => isUrlOrUploadPath(value)).withMessage('Image must be a valid URL or an uploaded image path.'),
  body('isActive').optional().isBoolean().withMessage('isActive must be a boolean.'),
  body('displayOrder').optional().isNumeric().withMessage('Display order must be numeric.'),
  body('suggestedAmounts').optional().isArray({ min: 0 }).withMessage('Suggested amounts must be an array.'),
  body('suggestedAmounts.*').optional().isNumeric().withMessage('Each suggested amount must be numeric.'),
];

export const categoryUpdateValidators = [
  body('nameHindi').optional().trim().isLength({ min: 2, max: 100 }).withMessage('Hindi category name must be 2–100 characters.'),
  body('nameEnglish').optional().trim().isLength({ min: 2, max: 100 }).withMessage('English category name must be 2–100 characters.'),
  body('slug').optional().trim().matches(/^[a-z0-9-]+$/).withMessage('Slug must use lowercase letters, numbers, and hyphens only.'),
  body('descriptionHindi').optional().trim().isLength({ max: 1000 }).withMessage('Hindi description must be 1000 characters or fewer.'),
  body('descriptionEnglish').optional().trim().isLength({ max: 1000 }).withMessage('English description must be 1000 characters or fewer.'),
  body('purpose').optional().trim().isLength({ max: 2000 }).withMessage('Purpose must be 2000 characters or fewer.'),
  body('image').optional({ values: 'falsy' }).custom((value) => isUrlOrUploadPath(value)).withMessage('Image must be a valid URL or an uploaded image path.'),
  body('isActive').optional().isBoolean().withMessage('isActive must be a boolean.'),
  body('displayOrder').optional().isNumeric().withMessage('Display order must be numeric.'),
  body('suggestedAmounts').optional().isArray({ min: 0 }).withMessage('Suggested amounts must be an array.'),
  body('suggestedAmounts.*').optional().isNumeric().withMessage('Each suggested amount must be numeric.'),
];

export const categoryStatusValidators = [
  body('isActive').isBoolean().withMessage('isActive must be a boolean.'),
];

export const categoryIdParamValidators = [
  param('id').trim().notEmpty().withMessage('Category ID is required.'),
];

export const donationCreateValidators = [
  body('category').trim().notEmpty().withMessage('Donation category is required.'),
  body('firstName').trim().isLength({ min: 2, max: 60 }).withMessage('First name is required (2–60 characters).'),
  body('lastName').trim().isLength({ min: 2, max: 60 }).withMessage('Last name is required (2–60 characters).'),
  body('email').trim().isEmail().withMessage('Please enter a valid email address.').normalizeEmail(),
  body('mobile').trim().matches(INDIAN_MOBILE_REGEX).withMessage('Please enter a valid 10-digit Indian mobile number.'),
  body('address').optional().trim().isLength({ max: 500 }).withMessage('Address must be 500 characters or fewer.'),
  body('city').optional().trim().isLength({ max: 100 }).withMessage('City must be 100 characters or fewer.'),
  body('state').optional().trim().isLength({ max: 100 }).withMessage('State must be 100 characters or fewer.'),
  body('pincode').optional().trim().isLength({ max: 10 }).withMessage('PIN code must be 10 characters or fewer.'),
  body('amount').isNumeric().withMessage('Amount must be numeric.').custom((value) => {
    const amt = Number(value);
    if (!Number.isFinite(amt) || amt <= 0) {
      throw new Error('Amount must be greater than zero.');
    }
    return true;
  }),
  body('message').optional().trim().isLength({ max: 1000 }).withMessage('Message must be 1000 characters or fewer.'),
  body('consent').isBoolean().withMessage('Consent is required.').custom((value) => {
    if (value !== true) {
      throw new Error('You must consent to the donation terms and privacy policy.');
    }
    return true;
  }),
];

export const donationReferenceParamValidators = [
  param('reference').trim().matches(/^[a-zA-Z0-9_-]{4,60}$/).withMessage('Invalid donation reference format.'),
];

export const receiptTokenParamValidators = [
  param('token').trim().matches(/^[a-zA-Z0-9_-]{20,100}$/).withMessage('Invalid receipt token format.'),
];

export const adminDonationQueryValidators = [
  query('page').optional().isInt({ min: 1 }).withMessage('Page must be a positive integer.'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit must be between 1 and 100.'),
  query('search').optional().trim().isLength({ max: 200 }).withMessage('Search must be 200 characters or fewer.'),
  query('status').optional().isIn(['PENDING', 'SUCCESS', 'FAILED', 'USER_DROPPED', 'ALL']).withMessage('Invalid status filter.'),
  query('category').optional().trim().isLength({ max: 100 }).withMessage('Category filter must be 100 characters or fewer.'),
  query('dateFrom').optional().isISO8601().withMessage('dateFrom must be a valid ISO date.'),
  query('dateTo').optional().isISO8601().withMessage('dateTo must be a valid ISO date.'),
  query('sort').optional().isIn(['createdAt', '-createdAt', 'amount', '-amount']).withMessage('Invalid sort field.'),
];

export const donationRetryValidators = [
  body('returnUrl').optional({ values: 'falsy' }).isURL({ require_tld: false }).withMessage('Invalid return URL.'),
];
