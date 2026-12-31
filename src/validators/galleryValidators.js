import { body, param } from 'express-validator';

export const galleryIdParamValidator = [
  param('id').isMongoId().withMessage('Invalid gallery ID.'),
];

export const categoryValidators = [
  body('name')
    .trim()
    .notEmpty()
    .withMessage('Category name is required.')
    .isLength({ max: 100 })
    .withMessage('Category name cannot exceed 100 characters.'),
  body('slug')
    .optional({ values: 'falsy' })
    .trim()
    .toLowerCase()
    .matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .withMessage('Slug may contain only lowercase letters, numbers, and hyphens.')
    .isLength({ max: 120 })
    .withMessage('Slug cannot exceed 120 characters.'),
  body('description')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ max: 400 })
    .withMessage('Description cannot exceed 400 characters.'),
  body('isActive')
    .optional()
    .isBoolean()
    .withMessage('isActive must be a boolean.'),
  body('displayOrder')
    .optional()
    .isInt({ min: 0, max: 100000 })
    .withMessage('Display order must be a non-negative integer.'),
];

export const galleryItemValidators = [
  body('mediaType')
    .isIn(['IMAGE', 'VIDEO'])
    .withMessage('Media type must be IMAGE or VIDEO.'),
  body('title')
    .trim()
    .notEmpty()
    .withMessage('Title is required.')
    .isLength({ max: 180 })
    .withMessage('Title cannot exceed 180 characters.'),
  body('url')
    .trim()
    .notEmpty()
    .withMessage('Media URL is required.')
    .isLength({ max: 1500 })
    .withMessage('Media URL is too long.'),
  body('description')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ max: 1200 })
    .withMessage('Description cannot exceed 1200 characters.'),
  body('altText')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ max: 260 })
    .withMessage('Alt text cannot exceed 260 characters.'),
  body('thumbnailUrl')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ max: 1500 })
    .withMessage('Thumbnail URL is too long.'),
  body('category')
    .isMongoId()
    .withMessage('Please select a valid gallery category.'),
  body('isActive')
    .optional()
    .isBoolean()
    .withMessage('isActive must be a boolean.'),
  body('isFeatured')
    .optional()
    .isBoolean()
    .withMessage('isFeatured must be a boolean.'),
  body('displayOrder')
    .optional()
    .isInt({ min: 0, max: 100000 })
    .withMessage('Display order must be a non-negative integer.'),
];

export const statusToggleValidators = [
  ...galleryIdParamValidator,
  body('isActive').isBoolean().withMessage('isActive must be a boolean.'),
];

export const featuredToggleValidators = [
  ...galleryIdParamValidator,
  body('isFeatured').isBoolean().withMessage('isFeatured must be a boolean.'),
];

export const orderUpdateValidators = [
  ...galleryIdParamValidator,
  body('displayOrder')
    .isInt({ min: 0, max: 100000 })
    .withMessage('Display order must be a non-negative integer.'),
];
