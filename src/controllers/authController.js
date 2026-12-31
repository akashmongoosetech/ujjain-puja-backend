import { User } from '../models/User.js';
import { Admin } from '../models/Admin.js';
import { Setting } from '../models/Setting.js';
import { env } from '../config/env.js';
import {
  createOtpExpiryDate,
  generateNumericOtp,
  generateOpaqueResetToken,
  hashResetToken,
  hashSecret,
  verifySecret,
} from '../services/otpService.js';
import { clearAuthCookie, setAuthCookie, signJwt } from '../services/tokenService.js';
import { sendPasswordResetEmail, sendVerificationOtpEmail } from '../services/emailService.js';
import { buildPublicUploadPath } from '../middleware/upload.js';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { normalizeIdentifier, normalizeMobile } from '../utils/slug.js';

function buildIdentifierQuery(identifier) {
  const norm = normalizeIdentifier(identifier);
  const digits = normalizeMobile(identifier);
  const clauses = [{ email: norm }, { username: norm }];
  if (digits.length === 10) {
    clauses.push({ mobile: { $regex: `${digits}$` } });
  }
  return { $or: clauses };
}

export const registerUser = asyncHandler(async (req, res) => {
  const settings = await Setting.findOne({ key: 'platform' });
  if (settings && settings.allowNewRegistrations === false) {
    throw forbidden('New registrations are currently disabled by administrator settings.');
  }

  const { firstName, lastName, username, email, address, password } = req.body;
  const cleanEmail = normalizeIdentifier(email);
  const cleanUsername = normalizeIdentifier(username);

  const existing = await User.findOne({
    deletedAt: null,
    $or: [{ email: cleanEmail }, { username: cleanUsername }],
  });
  if (existing) {
    if (existing.email === cleanEmail) {
      throw conflict('An account with this email address is already registered.');
    }
    throw conflict('That username is already taken. Please choose another.');
  }

  if (!req.file) {
    throw badRequest('Profile picture is required (JPG, JPEG, PNG, or WEBP, max 2 MB).', 'AVATAR_REQUIRED');
  }

  const avatarUrl = buildPublicUploadPath('users', req.file.filename);
  const passwordHash = await hashSecret(password);
  const plainOtp = generateNumericOtp();
  const emailOtpHash = await hashSecret(plainOtp);

  const user = await User.create({
    firstName: firstName.trim(),
    lastName: lastName.trim(),
    username: cleanUsername,
    email: cleanEmail,
    mobile: '', // Optional at signup; can be added from profile
    address: address.trim(),
    avatarUrl,
    role: 'USER', // Strictly enforced server-side
    status: 'ACTIVE',
    isEmailVerified: false,
    passwordHash,
    emailOtpHash,
    emailOtpExpiresAt: createOtpExpiryDate(),
    emailOtpAttempts: 0,
    emailOtpLastSentAt: new Date(),
  });

  const emailResult = await sendVerificationOtpEmail({
    to: user.email,
    firstName: user.firstName,
    otp: plainOtp,
  });

  res.status(201).json({
    success: true,
    message: 'Account created. Please verify your email address with the 6-digit OTP sent to you.',
    data: {
      email: user.email,
      emailSent: emailResult.delivered,
    },
  });
});

export const verifyEmailOtp = asyncHandler(async (req, res) => {
  const cleanEmail = normalizeIdentifier(req.body.email);
  const submittedOtp = String(req.body.otp).trim();

  const user = await User.findOne({ email: cleanEmail, deletedAt: null }).select(
    '+emailOtpHash +emailOtpExpiresAt +emailOtpAttempts'
  );
  if (!user) throw notFound('Account not found for this email address.');
  if (user.isEmailVerified) {
    return res.json({ success: true, message: 'Email is already verified. You can sign in now.' });
  }

  if ((user.emailOtpAttempts || 0) >= env.otpMaxAttempts) {
    throw badRequest('Maximum OTP attempts exceeded. Please request a new OTP.', 'OTP_LOCKED');
  }
  if (!user.emailOtpHash || !user.emailOtpExpiresAt) {
    throw badRequest('No active OTP found. Please click Resend OTP.', 'OTP_MISSING');
  }
  if (Date.now() > user.emailOtpExpiresAt.getTime()) {
    throw badRequest('This OTP has expired. Please request a new OTP.', 'OTP_EXPIRED');
  }

  const valid = await verifySecret(submittedOtp, user.emailOtpHash);
  if (!valid) {
    user.emailOtpAttempts = (user.emailOtpAttempts || 0) + 1;
    await user.save();
    throw badRequest('Incorrect OTP code. Please check and try again.', 'OTP_INVALID');
  }

  user.isEmailVerified = true;
  user.emailOtpHash = null;
  user.emailOtpExpiresAt = null;
  user.emailOtpAttempts = 0;
  await user.save();

  res.json({
    success: true,
    message: 'Email verified successfully. You may now sign in.',
  });
});

export const resendOtp = asyncHandler(async (req, res) => {
  const cleanEmail = normalizeIdentifier(req.body.email);
  const user = await User.findOne({ email: cleanEmail, deletedAt: null }).select(
    '+emailOtpLastSentAt'
  );
  if (!user) throw notFound('Account not found for this email address.');
  if (user.isEmailVerified) {
    throw badRequest('This email address is already verified.');
  }

  const cooldownMs = env.otpResendCooldownSeconds * 1000;
  const elapsed = user.emailOtpLastSentAt ? Date.now() - user.emailOtpLastSentAt.getTime() : cooldownMs;
  if (elapsed < cooldownMs) {
    const retryAfterSec = Math.ceil((cooldownMs - elapsed) / 1000);
    throw badRequest(`Please wait ${retryAfterSec}s before requesting a new OTP.`, 'OTP_COOLDOWN', {
      retryAfterSec,
    });
  }

  const plainOtp = generateNumericOtp();
  user.emailOtpHash = await hashSecret(plainOtp);
  user.emailOtpExpiresAt = createOtpExpiryDate();
  user.emailOtpAttempts = 0;
  user.emailOtpLastSentAt = new Date();
  await user.save();

  const emailResult = await sendVerificationOtpEmail({
    to: user.email,
    firstName: user.firstName,
    otp: plainOtp,
  });

  res.json({
    success: true,
    message: 'A fresh OTP has been sent to your email address.',
    data: {
      retryAfterSec: env.otpResendCooldownSeconds,
      emailSent: emailResult.delivered,
    },
  });
});

export const loginUser = asyncHandler(async (req, res) => {
  const { identifier, password, rememberMe = false } = req.body;
  const user = await User.findOne({
    deletedAt: null,
    ...buildIdentifierQuery(identifier),
  }).select('+passwordHash');

  if (!user) throw unauthorized('Invalid login credentials.');
  if (user.status === 'INACTIVE') {
    throw forbidden('Your account is deactivated. Please contact support.', 'ACCOUNT_INACTIVE');
  }

  const ok = await verifySecret(password, user.passwordHash);
  if (!ok) throw unauthorized('Invalid login credentials.');

  if (!user.isEmailVerified) {
    throw forbidden('Please verify your email address with the OTP before logging in.', 'EMAIL_NOT_VERIFIED');
  }

  const expiresIn = rememberMe ? '30d' : env.jwtExpiresIn;
  const token = signJwt({ sub: user._id.toString(), role: 'USER' }, expiresIn);
  setAuthCookie(res, token, Boolean(rememberMe));

  res.json({
    success: true,
    data: {
      token,
      user: user.toJSON(),
    },
  });
});

export const loginAdmin = asyncHandler(async (req, res) => {
  const { identifier, password, rememberMe = false } = req.body;
  const admin = await Admin.findOne(buildIdentifierQuery(identifier)).select('+passwordHash');

  if (!admin) throw unauthorized('Invalid administrator credentials.');
  if (admin.status === 'INACTIVE') {
    throw forbidden('This administrator account is disabled.', 'ACCOUNT_INACTIVE');
  }

  const ok = await verifySecret(password, admin.passwordHash);
  if (!ok) throw unauthorized('Invalid administrator credentials.');

  const expiresIn = rememberMe ? '30d' : env.jwtExpiresIn;
  const token = signJwt({ sub: admin._id.toString(), role: 'ADMIN' }, expiresIn);
  setAuthCookie(res, token, Boolean(rememberMe));

  res.json({
    success: true,
    data: {
      token,
      admin: admin.toJSON(),
    },
  });
});

export const logout = asyncHandler(async (_req, res) => {
  clearAuthCookie(res);
  res.json({ success: true, message: 'Signed out successfully.' });
});

export const getCurrentSession = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: {
      role: req.auth.role,
      account: req.auth.account.toJSON(),
    },
  });
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const cleanEmail = normalizeIdentifier(req.body.email);
  const user = await User.findOne({ email: cleanEmail, deletedAt: null });

  if (user) {
    const { rawToken, tokenHash, expiresAt } = generateOpaqueResetToken();
    user.resetPasswordTokenHash = tokenHash;
    user.resetPasswordExpiresAt = expiresAt;
    await user.save();

    const resetUrl = `${env.frontendUrl.replace(/\/$/, '')}/reset-password?token=${encodeURIComponent(rawToken)}`;
    await sendPasswordResetEmail({ to: user.email, resetUrl });
  }

  // Always return neutral message to prevent email enumeration
  res.json({
    success: true,
    message: 'If an account matches that email, a password reset link has been sent.',
  });
});

export const resetPassword = asyncHandler(async (req, res) => {
  const tokenHash = hashResetToken(req.body.token);
  const user = await User.findOne({
    deletedAt: null,
    resetPasswordTokenHash: tokenHash,
    resetPasswordExpiresAt: { $gt: new Date() },
  }).select('+resetPasswordTokenHash +resetPasswordExpiresAt');

  if (!user) {
    throw badRequest('Password reset link is invalid or has expired.', 'INVALID_RESET_TOKEN');
  }

  user.passwordHash = await hashSecret(req.body.password);
  user.resetPasswordTokenHash = null;
  user.resetPasswordExpiresAt = null;
  await user.save();

  res.json({ success: true, message: 'Password updated successfully. You may now sign in.' });
});
