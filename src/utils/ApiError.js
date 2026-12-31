export class ApiError extends Error {
  constructor(statusCode, message, code = 'ERROR', details = null) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

export const badRequest = (message, code = 'BAD_REQUEST', details = null) =>
  new ApiError(400, message, code, details);

export const unauthorized = (message = 'Authentication required.', code = 'UNAUTHORIZED') =>
  new ApiError(401, message, code);

export const forbidden = (message = 'Access denied.', code = 'FORBIDDEN') =>
  new ApiError(403, message, code);

export const notFound = (message = 'Resource not found.', code = 'NOT_FOUND') =>
  new ApiError(404, message, code);

export const conflict = (message, code = 'CONFLICT') =>
  new ApiError(409, message, code);

export const serviceUnavailable = (message = 'Service temporarily unavailable.', code = 'SERVICE_UNAVAILABLE') =>
  new ApiError(503, message, code);
