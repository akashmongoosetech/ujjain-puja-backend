import { body } from 'express-validator';

export const chatMessageValidators = [
  body('sessionId').trim().notEmpty().withMessage('Chat sessionId is required.'),
  body('message')
    .trim()
    .isLength({ min: 1, max: 1500 })
    .withMessage('Please enter a message between 1 and 1500 characters.'),
];

export const submitQueryValidators = [
  body('fullName').trim().isLength({ min: 2, max: 120 }).withMessage('Full name is required (min 2 characters).'),
  body('email').trim().isEmail().withMessage('Please enter a valid email address.').normalizeEmail(),
  body('mobile')
    .trim()
    .matches(/^[+\d\s-]{8,18}$/)
    .withMessage('Please enter a valid mobile number.'),
  body('query').trim().isLength({ min: 5, max: 2000 }).withMessage('Query must be at least 5 characters.'),
  body('additionalDetails').optional().isString().isLength({ max: 2000 }),
  body('sessionId').optional().isString().isLength({ max: 120 }),
];

export const updateQueryValidators = [
  body('status')
    .optional()
    .isIn(['PENDING', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'])
    .withMessage('Invalid query status.'),
  body('internalRemarks').optional().isString().isLength({ max: 2000 }),
];

export const updateChatbotSettingsValidators = [
  body('enabled').optional().isBoolean(),
  body('assistantName').optional().trim().isLength({ min: 2, max: 80 }),
  body('welcomeMessage').optional().trim().isLength({ min: 5, max: 600 }),
  body('fallbackMessage').optional().trim().isLength({ min: 5, max: 600 }),
  body('contactNumber').optional().trim().isLength({ max: 30 }),
  body('whatsappNumber').optional().trim().isLength({ max: 30 }),
  body('supportEmail').optional({ values: 'falsy' }).trim().isEmail().withMessage('Support email must be valid.'),
  body('suggestedQuestions').optional().isArray({ max: 12 }),
  body('businessInfo').optional().isString().isLength({ max: 4000 }),
  body('publicFaqs').optional().isArray({ max: 40 }),
  body('allowGeneralKnowledge').optional().isBoolean(),
  body('minRelevanceScore').optional().isFloat({ min: 0.1, max: 0.95 }),
  body('maxContextDocs').optional().isInt({ min: 1, max: 12 }),
  body('maxHistoryMessages').optional().isInt({ min: 2, max: 20 }),
];
