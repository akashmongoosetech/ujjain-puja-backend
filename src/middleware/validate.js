import { validationResult } from 'express-validator';
import { badRequest } from '../utils/ApiError.js';

/**
 * Zod-schema validator factory for routes that declare a zod schema
 * (e.g. adminSeoRoutes). Parses req.body, replaces it with the parsed
 * output (defaults/coercion applied), or forwards a VALIDATION_ERROR.
 */
export function validate(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      const issues = (result.error?.issues || []).map((issue) => ({
        field: (issue.path || []).join('.') || 'body',
        message: issue.message,
      }));
      return next(
        badRequest(issues[0]?.message || 'Validation failed.', 'VALIDATION_ERROR', issues)
      );
    }
    req.body = result.data;
    return next();
  };
}

export function validateRequest(req, _res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const formatted = errors.array().map((e) => ({
      field: e.path || e.param,
      message: e.msg,
    }));
    return next(badRequest(formatted[0]?.message || 'Validation failed.', 'VALIDATION_ERROR', formatted));
  }
  return next();
}
