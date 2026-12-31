import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';

export function generateNumericOtp() {
  return String(100000 + (crypto.randomInt(0, 900000)));
}

export async function hashSecret(plain) {
  return bcrypt.hash(String(plain), 10);
}

export async function verifySecret(plain, hash) {
  if (!plain || !hash) return false;
  return bcrypt.compare(String(plain), hash);
}

export function createOtpExpiryDate() {
  return new Date(Date.now() + env.otpExpiryMinutes * 60 * 1000);
}

export function generateOpaqueResetToken() {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  return {
    rawToken,
    tokenHash,
    expiresAt: new Date(Date.now() + 30 * 60 * 1000), // 30 min
  };
}

export function hashResetToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}
