import { body, param, query } from 'express-validator';
import {
  ALLOWED_BLOG_MODES,
  ALLOWED_ICON_KEYS,
  ALLOWED_SERVICE_KEYS,
  ALLOWED_TESTIMONIAL_STYLES,
  TESTIMONIAL_STATUSES,
  isSafeUrl,
} from '../services/homepageRules.js';

export const updateHomepageSettingsValidator = [
  body('hero').optional().isObject().withMessage('Hero settings must be an object.'),
  body('hero.enabled').optional().isBoolean(),
  body('hero.eyebrow').optional().isString().isLength({ max: 100 }),
  body('hero.heading').optional().isString().trim().isLength({ min: 1, max: 160 }).withMessage('Hero heading must be 1–160 characters.'),
  body('hero.subheading').optional().isString().isLength({ max: 180 }),
  body('hero.description').optional().isString().isLength({ max: 500 }),
  body('hero.backgroundImage')
    .optional()
    .isString()
    .custom((val) => isSafeUrl(val, { allowEmpty: false }))
    .withMessage('Hero background image must be a safe relative path or http(s) URL.'),
  body('hero.primaryCtaText').optional().isString().isLength({ max: 60 }),
  body('hero.primaryCtaLink')
    .optional()
    .isString()
    .custom((val) => isSafeUrl(val, { allowEmpty: false, allowHash: true }))
    .withMessage('Primary CTA link must be a safe relative path, #anchor, or http(s) URL.'),
  body('hero.secondaryCtaText').optional().isString().isLength({ max: 60 }),
  body('hero.secondaryCtaLink')
    .optional()
    .isString()
    .custom((val) => isSafeUrl(val, { allowEmpty: false, allowHash: true }))
    .withMessage('Secondary CTA link must be a safe relative path, #anchor, or http(s) URL.'),

  body('featuredServices').optional().isObject(),
  body('featuredServices.enabled').optional().isBoolean(),
  body('featuredServices.heading').optional().isString().isLength({ max: 120 }),
  body('featuredServices.description').optional().isString().isLength({ max: 320 }),
  body('featuredServices.maxItems').optional().isInt({ min: 1, max: 8 }).toInt(),
  body('featuredServices.selectedItems').optional().isArray({ max: 12 }),

  body('services').optional().isObject(),
  body('services.enabled').optional().isBoolean(),
  body('services.heading').optional().isString().isLength({ max: 120 }),
  body('services.description').optional().isString().isLength({ max: 360 }),
  body('services.pujaLimit').optional().isInt({ min: 1, max: 8 }).toInt(),
  body('services.showKundli').optional().isBoolean(),
  body('services.showLocalTaxi').optional().isBoolean(),
  body('services.showLongDistanceCab').optional().isBoolean(),
  body('services.displayOrder')
    .optional()
    .isArray()
    .custom((arr) => arr.every((k) => ALLOWED_SERVICE_KEYS.includes(String(k).toLowerCase())))
    .withMessage('Invalid service display order keys.'),

  body('blogs').optional().isObject(),
  body('blogs.enabled').optional().isBoolean(),
  body('blogs.heading').optional().isString().isLength({ max: 120 }),
  body('blogs.description').optional().isString().isLength({ max: 320 }),
  body('blogs.count').optional().isInt({ min: 1, max: 6 }).toInt(),
  body('blogs.mode')
    .optional()
    .isString()
    .custom((v) => ALLOWED_BLOG_MODES.includes(String(v).toUpperCase()))
    .withMessage('Blog display mode must be LATEST or FEATURED.'),

  body('testimonials').optional().isObject(),
  body('testimonials.enabled').optional().isBoolean(),
  body('testimonials.heading').optional().isString().isLength({ max: 120 }),
  body('testimonials.description').optional().isString().isLength({ max: 320 }),
  body('testimonials.count').optional().isInt({ min: 1, max: 12 }).toInt(),
  body('testimonials.displayStyle')
    .optional()
    .isString()
    .custom((v) => ALLOWED_TESTIMONIAL_STYLES.includes(String(v).toUpperCase()))
    .withMessage('Testimonial style must be CAROUSEL or GRID.'),

  body('whyChooseUs').optional().isObject(),
  body('whyChooseUs.enabled').optional().isBoolean(),
  body('whyChooseUs.heading').optional().isString().isLength({ max: 120 }),
  body('whyChooseUs.description').optional().isString().isLength({ max: 320 }),
  body('whyChooseUs.items').optional().isArray({ max: 10 }),
  body('whyChooseUs.items.*.title').optional().isString().isLength({ min: 1, max: 100 }),
  body('whyChooseUs.items.*.description').optional().isString().isLength({ min: 1, max: 320 }),
  body('whyChooseUs.items.*.icon')
    .optional()
    .isString()
    .custom((v) => ALLOWED_ICON_KEYS.includes(String(v).toLowerCase()))
    .withMessage('Unsupported icon identifier.'),

  body('howItWorks').optional().isObject(),
  body('howItWorks.enabled').optional().isBoolean(),
  body('howItWorks.heading').optional().isString().isLength({ max: 120 }),
  body('howItWorks.description').optional().isString().isLength({ max: 320 }),
  body('howItWorks.steps').optional().isArray({ max: 8 }),
  body('howItWorks.steps.*.title').optional().isString().isLength({ min: 1, max: 100 }),
  body('howItWorks.steps.*.description').optional().isString().isLength({ min: 1, max: 360 }),
];

export const publicTestimonialListValidator = [
  query('page').optional().isInt({ min: 1, max: 1000 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 50 }).toInt(),
];

export const submitTestimonialValidator = [
  body('name')
    .exists({ values: 'falsy' })
    .isString()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Please enter your name (2–100 characters).'),
  body('city').optional().isString().trim().isLength({ max: 80 }),
  body('state').optional().isString().trim().isLength({ max: 80 }),
  body('serviceUsed').optional().isString().trim().isLength({ max: 120 }),
  body('rating').isInt({ min: 1, max: 5 }).toInt().withMessage('Please choose a rating between 1 and 5.'),
  body('content')
    .exists({ values: 'falsy' })
    .isString()
    .trim()
    .isLength({ min: 15, max: 1000 })
    .withMessage('Please share at least 15 characters of feedback.'),
  body('email').optional({ checkFalsy: true }).isEmail().withMessage('Please enter a valid email address.'),
  body('profileImageUrl')
    .optional({ checkFalsy: true })
    .isString()
    .custom((val) => isSafeUrl(val))
    .withMessage('Profile image URL must be a valid http(s) URL or relative path.'),
];

export const adminTestimonialListValidator = [
  query('status')
    .optional()
    .isString()
    .custom((v) => v === 'ALL' || TESTIMONIAL_STATUSES.includes(String(v).toUpperCase()))
    .withMessage('Invalid testimonial status filter.'),
  query('search').optional().isString().isLength({ max: 100 }),
  query('page').optional().isInt({ min: 1, max: 1000 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
];

export const testimonialIdParamValidator = [
  param('id').isMongoId().withMessage('Invalid testimonial identifier.'),
];

export const adminCreateTestimonialValidator = [
  ...submitTestimonialValidator,
  body('status')
    .optional()
    .isString()
    .custom((v) => TESTIMONIAL_STATUSES.includes(String(v).toUpperCase())),
  body('isFeatured').optional().isBoolean(),
  body('displayOrder').optional().isInt({ min: 0, max: 999 }).toInt(),
  body('adminNote').optional().isString().isLength({ max: 500 }),
];

export const adminUpdateTestimonialValidator = [
  body('name').optional().isString().trim().isLength({ min: 2, max: 100 }),
  body('city').optional().isString().trim().isLength({ max: 80 }),
  body('state').optional().isString().trim().isLength({ max: 80 }),
  body('serviceUsed').optional().isString().trim().isLength({ max: 120 }),
  body('rating').optional().isInt({ min: 1, max: 5 }).toInt(),
  body('content').optional().isString().trim().isLength({ min: 15, max: 1000 }),
  body('profileImageUrl')
    .optional()
    .isString()
    .custom((val) => isSafeUrl(val))
    .withMessage('Profile image URL must be a valid http(s) URL or relative path.'),
  body('status')
    .optional()
    .isString()
    .custom((v) => TESTIMONIAL_STATUSES.includes(String(v).toUpperCase()))
    .withMessage('Status must be PENDING, APPROVED, or REJECTED.'),
  body('isFeatured').optional().isBoolean(),
  body('displayOrder').optional().isInt({ min: 0, max: 999 }).toInt(),
  body('adminNote').optional().isString().isLength({ max: 500 }),
];
