import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  forgotPassword,
  getCurrentSession,
  loginAdmin,
  loginUser,
  logout,
  registerUser,
  resendOtp,
  resetPassword,
  verifyEmailOtp,
} from '../controllers/authController.js';
import { authenticate } from '../middleware/auth.js';
import { createImageUploader } from '../middleware/upload.js';
import { validateRequest } from '../middleware/validate.js';
import {
  forgotPasswordValidators,
  loginValidators,
  otpVerifyValidators,
  resendOtpValidators,
  resetPasswordValidators,
  signupValidators,
} from '../validators/commonValidators.js';

const router = Router();
const userAvatarUpload = createImageUploader('users');

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many authentication attempts. Try again later.' },
});

// Dedicated registration rate limiter (HIGH-003)
const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10, // Max 10 registrations per IP per hour
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, code: 'REGISTER_RATE_LIMITED', message: 'Too many registration attempts. Please try again later.' },
});

router.post('/register', registerLimiter, userAvatarUpload.single('avatar'), signupValidators, validateRequest, registerUser);
router.post('/verify-email', authLimiter, otpVerifyValidators, validateRequest, verifyEmailOtp);
router.post('/resend-otp', authLimiter, resendOtpValidators, validateRequest, resendOtp);
router.post('/login', authLimiter, loginValidators, validateRequest, loginUser);
router.post('/admin/login', authLimiter, loginValidators, validateRequest, loginAdmin);
router.post('/logout', logout);
router.get('/me', authenticate, getCurrentSession);
router.post('/forgot-password', authLimiter, forgotPasswordValidators, validateRequest, forgotPassword);
router.post('/reset-password', authLimiter, resetPasswordValidators, validateRequest, resetPassword);

export default router;
