import { body } from 'express-validator';

export const strongPasswordRule = (field = 'password') =>
  body(field)
    .isString()
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters long.')
    .matches(/[A-Z]/)
    .withMessage('Password must contain at least one uppercase letter.')
    .matches(/[a-z]/)
    .withMessage('Password must contain at least one lowercase letter.')
    .matches(/\d/)
    .withMessage('Password must contain at least one number.')
    .matches(/[^A-Za-z0-9]/)
    .withMessage('Password must contain at least one special character.');

export const signupValidators = [
  body('firstName').trim().isLength({ min: 2, max: 60 }).withMessage('First name is required.'),
  body('lastName').trim().isLength({ min: 2, max: 60 }).withMessage('Last name is required.'),
  body('username')
    .trim()
    .matches(/^[a-zA-Z0-9_]{3,24}$/)
    .withMessage('Username must be 3–24 characters using letters, numbers, or underscores.'),
  body('email').trim().isEmail().withMessage('Please enter a valid email address.').normalizeEmail(),
  body('address').trim().isLength({ min: 5, max: 500 }).withMessage('Full address is required.'),
  strongPasswordRule('password'),
];

export const loginValidators = [
  body('identifier').trim().notEmpty().withMessage('Email, username, or mobile is required.'),
  body('password').isString().notEmpty().withMessage('Password is required.'),
];

export const otpVerifyValidators = [
  body('email').trim().isEmail().withMessage('Valid email address is required.').normalizeEmail(),
  body('otp').trim().matches(/^\d{6}$/).withMessage('OTP must be a 6-digit numeric code.'),
];

export const resendOtpValidators = [
  body('email').trim().isEmail().withMessage('Valid email address is required.').normalizeEmail(),
];

export const forgotPasswordValidators = [
  body('email').trim().isEmail().withMessage('Valid email address is required.').normalizeEmail(),
];

export const resetPasswordValidators = [
  body('token').trim().notEmpty().withMessage('Reset token is required.'),
  strongPasswordRule('password'),
];

export const changePasswordValidators = [
  body('currentPassword').isString().notEmpty().withMessage('Current password is required.'),
  strongPasswordRule('newPassword'),
];

export const categoryValidators = [
  body('name').trim().isLength({ min: 2, max: 100 }).withMessage('Category name is required.'),
  body('shortDescription').trim().isLength({ min: 5, max: 500 }).withMessage('Description is required.'),
];

export const pujaValidators = [
  body('name').trim().isLength({ min: 2, max: 140 }).withMessage('Puja name is required.'),
  body('shortDescription').trim().isLength({ min: 5 }).withMessage('Short description is required.'),
  body('startingPrice').isNumeric().withMessage('Starting price must be numeric.'),
];

// Partial equivalents for PUT (fields optional, rules apply when present).
export const pujaUpdateValidators = [
  body('name').optional().trim().isLength({ min: 2, max: 140 }).withMessage('Puja name must be 2–140 characters.'),
  body('shortDescription').optional().trim().isLength({ min: 5 }).withMessage('Short description must be at least 5 characters.'),
  body('startingPrice').optional().isNumeric().withMessage('Starting price must be numeric.'),
];

export const categoryUpdateValidators = [
  body('name').optional().trim().isLength({ min: 2, max: 100 }).withMessage('Category name must be 2–100 characters.'),
  body('shortDescription').optional().trim().isLength({ min: 5, max: 500 }).withMessage('Description must be 5–500 characters.'),
];

function csvOrArrayNonEmpty(value) {
  const items = Array.isArray(value)
    ? value.map((s) => String(s).trim()).filter(Boolean)
    : String(value || '').split(',').map((s) => s.trim()).filter(Boolean);
  return items.length > 0;
}

export const panditValidators = [
  body('name').trim().isLength({ min: 2, max: 100 }).withMessage('Pandit name is required.'),
  body('experienceYears').isNumeric().withMessage('Experience years must be numeric.'),
  body('mobile').trim().isLength({ min: 8, max: 15 }).withMessage('Valid mobile number is required.'),
  body('address').trim().isLength({ min: 5, max: 500 }).withMessage('Address is required.'),
  body('specialization').custom(csvOrArrayNonEmpty).withMessage('At least one specialization is required.'),
  body('languages').custom(csvOrArrayNonEmpty).withMessage('At least one language is required.'),
  body('availability').optional().isIn(['AVAILABLE', 'BUSY', 'ON_LEAVE']).withMessage('Invalid availability.'),
  body('status').optional().isIn(['ACTIVE', 'INACTIVE']).withMessage('Invalid status.'),
];

export const panditUpdateValidators = [
  body('name').optional().trim().isLength({ min: 2, max: 100 }).withMessage('Pandit name must be 2–100 characters.'),
  body('experienceYears').optional().isNumeric().withMessage('Experience years must be numeric.'),
  body('mobile').optional().trim().isLength({ min: 8, max: 15 }).withMessage('Valid mobile number is required.'),
  body('address').optional().trim().isLength({ min: 5, max: 500 }).withMessage('Address must be 5–500 characters.'),
  body('specialization').optional().custom(csvOrArrayNonEmpty).withMessage('At least one specialization is required.'),
  body('languages').optional().custom(csvOrArrayNonEmpty).withMessage('At least one language is required.'),
  body('availability').optional().isIn(['AVAILABLE', 'BUSY', 'ON_LEAVE']).withMessage('Invalid availability.'),
  body('status').optional().isIn(['ACTIVE', 'INACTIVE']).withMessage('Invalid status.'),
];

export const bookingCreateValidators = [
  body('pujaId').optional().isString(),
  body('pujaSlug').optional().isString(),
  body('packageId').trim().notEmpty().withMessage('Package selection is required.'),
  body('pujaMode').isIn(['ONLINE', 'OFFLINE']).withMessage('Puja mode must be ONLINE or OFFLINE.'),
  body('preferredDate').matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Preferred date must be YYYY-MM-DD.'),
  body('preferredTime').isIn(['Morning', 'Afternoon', 'Evening']).withMessage('Invalid preferred time slot.'),
  body('devoteeDetails.fullName').trim().isLength({ min: 2 }).withMessage('Devotee full name is required.'),
  body('devoteeDetails.email').trim().isEmail().withMessage('Valid devotee email is required.'),
  body('devoteeDetails.mobile').trim().isLength({ min: 8, max: 15 }).withMessage('Valid mobile number is required.'),
];

export const contactValidators = [
  body('name').trim().isLength({ min: 2 }).withMessage('Name is required.'),
  body('email').trim().isEmail().withMessage('Valid email is required.'),
  body('phone').trim().isLength({ min: 8, max: 15 }).withMessage('Valid phone number is required.'),
  body('subject').trim().isLength({ min: 3 }).withMessage('Subject is required.'),
  body('message').trim().isLength({ min: 10, max: 2000 }).withMessage('Message must be at least 10 characters.'),
];
