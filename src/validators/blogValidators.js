import { body, param } from 'express-validator';

export const blogIdParamValidator = [
  param('id').isMongoId().withMessage('Invalid blog ID.'),
];

export const blogCommentIdParamValidator = [
  param('id').isMongoId().withMessage('Invalid comment ID.'),
];

export const submitCommentBlogIdParamValidator = [
  param('blogId').isMongoId().withMessage('Invalid blog ID.'),
];

export const createOrUpdateBlogValidators = [
  body('title')
    .trim()
    .notEmpty()
    .withMessage('Blog title is required.')
    .isLength({ max: 220 })
    .withMessage('Blog title cannot exceed 220 characters.'),
  body('slug')
    .optional({ values: 'falsy' })
    .trim()
    .toLowerCase()
    .matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .withMessage('Slug may contain only lowercase letters, numbers, and hyphens.')
    .isLength({ max: 240 })
    .withMessage('Slug cannot exceed 240 characters.'),
  body('excerpt')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ max: 600 })
    .withMessage('Excerpt cannot exceed 600 characters.'),
  body('content')
    .optional()
    .isString()
    .withMessage('Blog content must be valid text or HTML.'),
  body('sections')
    .optional()
    .isArray()
    .withMessage('Sections must be an array.'),
  body('featuredImage')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ max: 1000 })
    .withMessage('Featured image URL is too long.'),
  body('featuredImageAltText')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ max: 240 })
    .withMessage('Featured image alt text cannot exceed 240 characters.'),
  body('category')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ max: 100 })
    .withMessage('Category cannot exceed 100 characters.'),
  body('author')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ max: 120 })
    .withMessage('Author cannot exceed 120 characters.'),
  body('isFeatured')
    .optional()
    .isBoolean()
    .withMessage('isFeatured must be a boolean.'),
  body('status')
    .optional()
    .isIn(['DRAFT', 'PUBLISHED', 'UNPUBLISHED'])
    .withMessage('Status must be DRAFT, PUBLISHED, or UNPUBLISHED.'),
  body('seo')
    .optional()
    .isObject()
    .withMessage('SEO settings must be an object.'),
];

export const updateBlogStatusValidators = [
  ...blogIdParamValidator,
  body('status')
    .isIn(['DRAFT', 'PUBLISHED', 'UNPUBLISHED'])
    .withMessage('Status must be DRAFT, PUBLISHED, or UNPUBLISHED.'),
];

export const updateBlogFeaturedValidators = [
  ...blogIdParamValidator,
  body('isFeatured')
    .isBoolean()
    .withMessage('isFeatured must be a boolean.'),
];

export const createBlogCommentValidators = [
  ...submitCommentBlogIdParamValidator,
  body('comment')
    .trim()
    .notEmpty()
    .withMessage('Please enter a comment before submitting.')
    .isLength({ min: 2, max: 2000 })
    .withMessage('Comment must be between 2 and 2000 characters.'),
];
