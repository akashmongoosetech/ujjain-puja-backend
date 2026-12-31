import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { Admin } from '../models/Admin.js';
import { verifyJwt } from '../services/tokenService.js';
import { forbidden, unauthorized } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function extractToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  if (req.cookies && req.cookies[env.jwtCookieName]) {
    return req.cookies[env.jwtCookieName];
  }
  return null;
}

export const authenticate = asyncHandler(async (req, _res, next) => {
  const token = extractToken(req);
  if (!token) {
    throw unauthorized('Authentication token is missing.');
  }

  let payload;
  try {
    payload = verifyJwt(token);
  } catch {
    throw unauthorized('Invalid or expired authentication token.', 'TOKEN_EXPIRED');
  }

  if (payload.role === 'ADMIN') {
    const admin = await Admin.findById(payload.sub);
    if (!admin || admin.status !== 'ACTIVE') {
      throw unauthorized('Administrator account is unavailable or disabled.');
    }
    req.auth = { id: admin._id.toString(), role: 'ADMIN', account: admin };
    return next();
  }

  if (payload.role === 'USER') {
    const user = await User.findById(payload.sub);
    if (!user || user.deletedAt || user.status !== 'ACTIVE') {
      throw unauthorized('User account is deactivated or no longer exists.');
    }
    if (!user.isEmailVerified) {
      throw forbidden('Please verify your email address before accessing this resource.', 'EMAIL_NOT_VERIFIED');
    }
    req.auth = { id: user._id.toString(), role: 'USER', account: user };
    return next();
  }

  throw unauthorized('Invalid token role.');
});

export function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.auth) {
      return next(unauthorized('Authentication required.'));
    }
    if (!allowedRoles.includes(req.auth.role)) {
      return next(forbidden('You do not have permission to perform this action.'));
    }
    return next();
  };
}

export const optionalAuthenticate = asyncHandler(async (req, _res, next) => {
  const token = extractToken(req);
  if (!token) return next();
  try {
    const payload = verifyJwt(token);
    if (payload.role === 'USER') {
      const user = await User.findById(payload.sub);
      if (user && !user.deletedAt && user.status === 'ACTIVE' && user.isEmailVerified) {
        req.auth = { id: user._id.toString(), role: 'USER', account: user };
      }
    } else if (payload.role === 'ADMIN') {
      const admin = await Admin.findById(payload.sub);
      if (admin && admin.status === 'ACTIVE') {
        req.auth = { id: admin._id.toString(), role: 'ADMIN', account: admin };
      }
    }
  } catch {
    // Ignore invalid optional tokens on public endpoints
  }
  return next();
});
