import { env } from '../config/env.js';
import { EmailLog } from '../models/EmailLog.js';
import { BUSINESS } from '../config/business.js';

function wrapEmailLayout(title, bodyHtml) {
  return `
    <div style="font-family: Arial, sans-serif; background:#FFF9F0; padding:24px; color:#35251D;">
      <div style="max-width:560px; margin:0 auto; background:#FFFFFF; border:1px solid #E5DDD0; border-radius:12px; overflow:hidden;">
        <div style="background:#701F27; color:#FFFFFF; padding:18px 24px;">
          <h1 style="margin:0; font-size:20px;">Ujjain Puja</h1>
        </div>
        <div style="padding:24px;">
          <h2 style="margin:0 0 12px; color:#701F27; font-size:18px;">${title}</h2>
          ${bodyHtml}
        </div>
        <div style="padding:14px 24px; background:#FAF7F2; border-top:1px solid #E5DDD0; font-size:12px; color:#665045;">
          Jai Shri Mahakal · Automated notification from Ujjain Puja
        </div>
      </div>
    </div>
  `;
}

function isBrevoConfigured() {
  return Boolean(env.brevoApiKey && env.emailFrom);
}

function getSender() {
  return { name: env.emailFromName || 'Ujjayini Puja', email: env.emailFrom };
}

function getReplyTo(replyTo) {
  return replyTo || env.emailReplyTo || env.emailFrom;
}

/**
 * Verify Brevo API reachability/auth once at startup and log the outcome.
 * Never throws.
 */
export async function verifyEmailTransport() {
  if (!isBrevoConfigured()) {
    console.warn('[EMAIL] Brevo not configured (BREVO_API_KEY/EMAIL_FROM) — all emails will be skipped.');
    return { ok: false, reason: 'BREVO_NOT_CONFIGURED' };
  }
  try {
    const res = await fetch('https://api.brevo.com/v3/account', {
      method: 'GET',
      headers: { 'api-key': env.brevoApiKey, accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      console.error(`[EMAIL] Brevo verification failed: HTTP ${res.status}`);
      return { ok: false, reason: 'BREVO_VERIFY_FAILED', status: res.status };
    }
    console.log(`[EMAIL] Brevo ready (from ${env.emailFrom}).`);
    return { ok: true };
  } catch (err) {
    console.error(`[EMAIL] Brevo verification failed: ${err.message}`);
    return { ok: false, reason: 'BREVO_VERIFY_FAILED', error: err.message };
  }
}

const MAX_RETRIES = 3;
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

async function recordLog(fields, logId) {
  try {
    if (logId) await EmailLog.findByIdAndUpdate(logId, fields);
    else await EmailLog.create(fields);
  } catch (err) {
    console.error('[EMAIL] EmailLog write failed:', err.message);
  }
}

async function sendBrevoRequest(payload, logId, eventType, recipient, subject) {
  let lastError = null;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    if (attempt > 0) {
      const delay = Math.min(1000 * Math.pow(2, attempt - 1), 8000);
      await new Promise((r) => setTimeout(r, delay));
    }
    try {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': env.brevoApiKey,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        await recordLog(
          { status: 'accepted_by_provider', messageId: data.messageId || data.message_id || null, errorSummary: '' },
          logId
        );
        return { delivered: true, messageId: data.messageId || data.message_id || null };
      }
      // Permanent failures: do not retry
      if (!RETRYABLE_STATUSES.has(res.status)) {
        console.warn(`[EMAIL] Brevo rejected (${res.status}): ${JSON.stringify(data)}`);
        await recordLog(
          { status: 'failed', errorSummary: `HTTP ${res.status}: ${data.message || data.code || 'rejected'}` },
          logId
        );
        return { delivered: false, reason: 'BREVO_REJECTED', status: res.status, error: data.message || data.code };
      }
      lastError = new Error(`HTTP ${res.status}: ${data.message || ''}`);
      // retry
    } catch (err) {
      lastError = err;
    }
  }
  console.warn(`[EMAIL] Brevo send failed after retries: ${lastError?.message}`);
  await recordLog(
    { status: 'failed', errorSummary: `Retry exhausted: ${lastError?.message || 'unknown'}` },
    logId
  );
  return { delivered: false, reason: 'BREVO_SEND_FAILED', error: lastError?.message };
}

export async function sendContactEnquiryNotificationEmail({ to, enquiry, replyTo }) {
  const safeName = escapeHtml(enquiry.name);
  const safeEmail = escapeHtml(enquiry.email);
  const safePhone = escapeHtml(enquiry.phone);
  const safeSubject = escapeHtml(enquiry.subject);
  const safeMessage = escapeHtml(enquiry.message);
  return sendEmail({
    to,
    replyTo: replyTo || enquiry.email,
    subject: `New Contact Enquiry — ${enquiry.subject}`,
    text: `New contact enquiry from ${enquiry.name} (${enquiry.email}, ${enquiry.phone}): ${enquiry.subject}\n\n${enquiry.message}`,
    html: wrapEmailLayout(
      'New Contact Enquiry',
      `<p>A new contact enquiry has been submitted:</p>
       <ul style="line-height:1.8;">
         <li><strong>Name:</strong> ${safeName}</li>
         <li><strong>Email:</strong> ${safeEmail}</li>
         <li><strong>Phone:</strong> ${safePhone}</li>
         <li><strong>Subject:</strong> ${safeSubject}</li>
         <li><strong>Message:</strong> ${safeMessage}</li>
       </ul>`
    ),
  });
}

export async function sendContactEnquiryAcknowledgmentEmail({ to, enquiry, replyTo }) {
  const safeName = escapeHtml(enquiry.name);
  return sendEmail({
    to,
    replyTo: replyTo || 'admin@sosapient.in',
    subject: `We Received Your Enquiry — Ujjain Puja`,
    text: `Namaste ${enquiry.name}, thank you for contacting Ujjain Puja. We received your enquiry "${enquiry.subject}" and will respond shortly.`,
    html: wrapEmailLayout(
      'We Received Your Enquiry',
      `<p>Namaste ${safeName},</p>
       <p>Thank you for contacting Ujjain Puja. We have received your enquiry and our team will respond shortly.</p>`
    ),
  });
}

export async function sendEmail({ to, subject, html, text, replyTo, cc, bcc, attachments, eventType }) {
  if (!isBrevoConfigured()) {
    console.warn(`[EMAIL] Brevo not configured — skipped sending "${subject}" to ${to}`);
    try {
      await EmailLog.create({
        eventType: eventType || 'general',
        recipient: Array.isArray(to) ? String(to[0]) : String(to),
        subject,
        provider: 'brevo',
        status: 'failed',
        errorSummary: 'BREVO_NOT_CONFIGURED',
      });
    } catch (err) {
      console.error('[EMAIL] EmailLog create failed:', err.message);
    }
    return { delivered: false, reason: 'BREVO_NOT_CONFIGURED' };
  }
  const recipients = (Array.isArray(to) ? to : [to])
    .filter(Boolean)
    .map((email) => String(email).trim());
  if (recipients.length === 0) {
    console.warn(`[EMAIL] No recipients — skipped "${subject}"`);
    return { delivered: false, reason: 'NO_RECIPIENTS' };
  }
  const primaryRecipient = recipients[0];
  let logId = null;
  try {
    const log = await EmailLog.create({
      eventType: eventType || 'general',
      recipient: primaryRecipient,
      subject,
      provider: 'brevo',
      status: 'queued',
    });
    logId = log._id;
  } catch (err) {
    console.error('[EMAIL] EmailLog create failed:', err.message);
  }

  const payload = {
    sender: getSender(),
    to: recipients.map((email) => ({ email })),
    subject,
    htmlContent: html,
    textContent: text,
    replyTo: { email: getReplyTo(replyTo) },
  };
  if (cc) payload.cc = (Array.isArray(cc) ? cc : [cc]).filter(Boolean).map((e) => ({ email: String(e).trim() }));
  if (bcc) payload.bcc = (Array.isArray(bcc) ? bcc : [bcc]).filter(Boolean).map((e) => ({ email: String(e).trim() }));
  if (attachments && attachments.length) payload.attachment = attachments;
  return sendBrevoRequest(payload, logId, eventType, primaryRecipient, subject);
}


export async function sendVerificationOtpEmail({ to, firstName, otp }) {
  return sendEmail({
    to,
    subject: 'Verify Your Email – Ujjain Puja OTP',
    text: `Namaste ${firstName || 'Devotee'}, your verification OTP is ${otp}. It expires in ${env.otpExpiryMinutes} minutes.`,
    html: wrapEmailLayout(
      'Verify Your Email Address',
      `<p>Namaste ${firstName || 'Devotee'},</p>
       <p>Use the following 6-digit One-Time Password (OTP) to verify your Ujjain Puja account:</p>
       <p style="font-size:28px; font-weight:bold; letter-spacing:6px; color:#E87516; margin:16px 0;">${otp}</p>
       <p>This code expires in <strong>${env.otpExpiryMinutes} minutes</strong>. Never share your OTP with anyone.</p>`
    ),
  });
}

export async function sendPasswordResetEmail({ to, resetUrl }) {
  return sendEmail({
    to,
    subject: 'Password Reset Request – Ujjain Puja',
    text: `Reset your Ujjain Puja password using this link (valid for 30 minutes): ${resetUrl}`,
    html: wrapEmailLayout(
      'Reset Your Password',
      `<p>We received a request to reset your password. Click the button below within 30 minutes:</p>
       <p style="margin:20px 0;">
         <a href="${resetUrl}" style="display:inline-block; background:#E87516; color:#FFFFFF; padding:12px 22px; text-decoration:none; border-radius:8px; font-weight:bold;">
           Reset Password
         </a>
       </p>
       <p style="font-size:12px; color:#665045;">If you did not request this, you can safely ignore this email.</p>`
    ),
  });
}

export async function sendBookingConfirmationEmail({ to, booking }) {
  const safeUserName = escapeHtml(booking.userName);
  const safeBookingId = escapeHtml(booking.bookingId);
  const safePujaName = escapeHtml(booking.pujaName);
  const safePujaModeLabel = escapeHtml(booking.pujaModeLabel);
  const safePreferredDate = escapeHtml(booking.preferredDate);
  const safePreferredTime = escapeHtml(booking.preferredTime);
  const safeStatus = escapeHtml(booking.status);
  const safeAmount = escapeHtml(booking.amount);
  return sendEmail({
    to,
    subject: `Booking Received: ${booking.bookingId} – Ujjain Puja`,
    text: `Namaste ${booking.userName}, your booking ${booking.bookingId} for ${booking.pujaName} (${booking.pujaModeLabel}) on ${booking.preferredDate} has been recorded with status ${booking.status}.`,
    html: wrapEmailLayout(
      'Booking Confirmation Received',
      `<p>Namaste ${safeUserName},</p>
       <p>Your puja booking request has been saved with the following details:</p>
       <ul style="line-height:1.8;">
         <li><strong>Booking ID:</strong> ${safeBookingId}</li>
         <li><strong>Puja:</strong> ${safePujaName}</li>
         <li><strong>Mode:</strong> ${safePujaModeLabel}</li>
         <li><strong>Preferred Date:</strong> ${safePreferredDate} (${safePreferredTime})</li>
         <li><strong>Total Amount:</strong> ₹${safeAmount}</li>
         <li><strong>Status:</strong> ${safeStatus}</li>
       </ul>`
    ),
  });
}

function wrapEmailLayout(title, contentHtml) {
  const siteName = BUSINESS.brandName;
  const siteUrl = BUSINESS.seo.url;
  const supportEmail = BUSINESS.email.primary;
  const supportPhone = BUSINESS.phone.display;
  const supportPhoneHref = BUSINESS.phone.href;
  const whatsappHref = BUSINESS.whatsapp.href;
  const address = BUSINESS.address.full;
  const year = new Date().getFullYear();
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0; padding:0; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background:#f5f0eb; color:#35251D;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f0eb; padding:40px 20px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width:600px; background:#FFFFFF; border-radius:12px; overflow:hidden; box-shadow:0 2px 8px rgba(112,31,39,0.08);">
          <!-- Header -->
          <tr>
            <td style="background:linear-gradient(135deg, #701F27 0%, #E87516 100%); padding:32px 24px; text-align:center;">
              <h1 style="margin:0; font-size:24px; font-weight:700; color:#FFFFFF; letter-spacing:0.5px;">${escapeHtml(siteName)}</h1>
              <p style="margin:8px 0 0; font-size:13px; color:#FFE8D6; font-weight:500;">${escapeHtml(title)}</p>
            </td>
          </tr>
          <!-- Content -->
          <tr>
            <td style="padding:32px 28px; line-height:1.6; color:#35251D;">
              ${contentHtml}
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="background:#FAF6F3; padding:24px 28px; text-align:center; border-top:1px solid #E8DCCC;">
              <p style="margin:0 0 8px; font-size:12px; color:#665045;">© ${year} ${escapeHtml(siteName)}. All rights reserved.</p>
              <p style="margin:0 0 4px; font-size:12px; color:#665045;">
                <a href="${escapeHtml(siteUrl)}" style="color:#E87516; text-decoration:none;">Visit Website</a>
              </p>
              <p style="margin:0 0 4px; font-size:12px; color:#665045;">
                <a href="${escapeHtml(supportPhoneHref)}" style="color:#E87516; text-decoration:none;">${escapeHtml(supportPhone)}</a> ·
                <a href="${escapeHtml(whatsappHref)}" target="_blank" style="color:#E87516; text-decoration:none;">WhatsApp</a> ·
                <a href="mailto:${escapeHtml(supportEmail)}" style="color:#E87516; text-decoration:none;">${escapeHtml(supportEmail)}</a>
              </p>
              <p style="margin:0 0 4px; font-size:11px; color:#99806D;">${escapeHtml(address)}</p>
              <p style="margin:12px 0 0; font-size:11px; color:#99806D;">This email was sent to you regarding your activity on ${escapeHtml(siteName)}. If you did not initiate this, please contact support.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function sendCustomerQueryConfirmationEmail({ to, queryDoc }) {
  return sendEmail({
    to,
    subject: `Query Received (${queryDoc.referenceId}) – Ujjain Puja`,
    text: `Namaste ${queryDoc.fullName}, thank you for contacting Ujjain Puja. Your query (${queryDoc.referenceId}) has been received: "${queryDoc.query}". Our team will respond soon.`,
    html: wrapEmailLayout(
      'We Received Your Query',
      `<p>Namaste ${escapeHtml(queryDoc.fullName)},</p>
       <p>Thank you for reaching out through Poojan Assistant. Your query has been logged with our support team:</p>
       <ul style="line-height:1.8;">
         <li><strong>Reference ID:</strong> ${escapeHtml(queryDoc.referenceId)}</li>
         <li><strong>Your Query:</strong> ${escapeHtml(queryDoc.query)}</li>
         <li><strong>Status:</strong> ${escapeHtml(queryDoc.status)}</li>
       </ul>
       <p style="font-size:13px; color:#665045;">Our team will review your message and get back to you shortly.</p>`
    ),
  });
}

export async function sendKundliConfirmationEmail({ to, request, supportPhone, supportEmail }) {
  return sendEmail({
    to,
    subject: `Kundli Request Confirmed (${request.requestId}) – Ujjain Puja`,
    text: `Namaste ${request.firstName} ${request.lastName}, your payment of ₹${request.amount} INR for Janam Kundli request ${request.requestId} is verified. Status: ${request.requestStatus}. Support: ${supportEmail || env.emailFrom} ${supportPhone || ''}`.trim(),
    html: wrapEmailLayout(
      'Kundli Request Confirmed',
      `<p>Namaste ${escapeHtml(request.firstName)} ${escapeHtml(request.lastName)},</p>
       <p>Your Cashfree payment has been verified and your personalized Janam Kundli request is now queued with our team:</p>
       <ul style="line-height:1.8;">
         <li><strong>Request ID:</strong> ${escapeHtml(request.requestId)}</li>
         <li><strong>Amount Paid:</strong> ₹${escapeHtml(request.amount)} ${escapeHtml(request.currency || 'INR')}</li>
         <li><strong>Payment Status:</strong> ${escapeHtml(request.paymentStatus)}</li>
         <li><strong>Transaction Reference:</strong> ${escapeHtml(request.paymentReference || request.paymentOrderId || '—')}</li>
         <li><strong>Request Status:</strong> ${escapeHtml(request.requestStatus)}</li>
       </ul>
       <p style="font-size:13px; color:#665045;">
         You can track progress anytime from your Devotee Dashboard under <strong>My Kundli Requests</strong>.
         For help, contact ${escapeHtml(supportEmail || BUSINESS.email.primary)}${supportPhone ? ` or ${escapeHtml(supportPhone)}` : ''}.
       </p>`
    ),
  });
}

export async function sendKundliStatusUpdateEmail({ to, request, note, supportEmail }) {
  const deliveredNote =
    request.requestStatus === 'DELIVERED' && request.deliveryMessage
      ? `<p><strong>Delivery Note:</strong> ${escapeHtml(request.deliveryMessage)}</p>`
      : '';
  return sendEmail({
    to,
    subject: `Kundli Update (${request.requestId}): ${request.requestStatus} – Ujjain Puja`,
    text: `Namaste ${request.firstName}, your Kundli request ${request.requestId} status is now ${request.requestStatus}.${note ? ` Note: ${note}` : ''}`,
    html: wrapEmailLayout(
      `Kundli Request ${escapeHtml(request.requestStatus)}`,
      `<p>Namaste ${escapeHtml(request.firstName)} ${escapeHtml(request.lastName)},</p>
        <p>Your Janam Kundli request <strong>${escapeHtml(request.requestId)}</strong> has moved to status <strong>${escapeHtml(request.requestStatus)}</strong>.</p>
        ${note ? `<p style="font-size:13px; color:#35251D;"><strong>Update:</strong> ${escapeHtml(note)}</p>` : ''}
        ${deliveredNote}
        <p style="font-size:13px; color:#665045;">Sign in to your dashboard under <strong>My Kundli Requests</strong> to view full details${request.requestStatus === 'DELIVERED' ? ' and access your completed Kundli link' : ''}. Need help? Email ${escapeHtml(supportEmail || BUSINESS.email.primary)}.</p>`
    ),
  });
}

/* ══════════════════════════════════════════════════════════════════════
   PUJA BOOKING EMAIL TEMPLATES
   ══════════════════════════════════════════════════════════════════════ */

/**
 * User Puja booking confirmation email.
 */
export async function sendPujaBookingConfirmationEmail({ to, booking }) {
  const safeUserName = escapeHtml(booking.userName);
  const safeBookingId = escapeHtml(booking.bookingId);
  const safePujaName = escapeHtml(booking.pujaName);
  const safePackageName = escapeHtml(booking.packageName);
  const safePreferredDate = escapeHtml(booking.preferredDate);
  const safePreferredTime = escapeHtml(booking.preferredTime);
  const safeStatus = escapeHtml(booking.status);
  const safePaymentStatus = escapeHtml(booking.paymentStatus);
  const safePaymentMethod = escapeHtml(booking.paymentMethodLabel || booking.paymentMethod);
  const safeAmount = escapeHtml(String(booking.amount));

  let paymentStatusText = '';
  let paymentStatusHtml = '';
  if (booking.paymentStatus === 'PAID') {
    paymentStatusText = 'Your payment has been verified and confirmed.';
    paymentStatusHtml = `<p style="color:#15803d; font-weight:bold;">Payment Status: Verified & Paid</p>`;
  } else if (booking.paymentStatus === 'PAYMENT_DUE' || booking.paymentStatus === 'PENDING') {
    paymentStatusText = 'Payment is pending. Please complete payment to confirm your booking.';
    paymentStatusHtml = `<p style="color:#d97706; font-weight:bold;">Payment Status: Pending</p>`;
  } else if (booking.paymentStatus === 'FAILED') {
    paymentStatusText = 'Payment failed. Please retry payment.';
    paymentStatusHtml = `<p style="color:#dc2626; font-weight:bold;">Payment Status: Failed</p>`;
  }

  const paymentUrl = `${env.siteUrl}/user/bookings`;
  return sendEmail({
    to,
    subject: `Your Puja Booking Confirmation — ${booking.bookingId}`,
    text: `Namaste ${booking.userName}, your puja booking ${booking.bookingId} for ${booking.pujaName} (${booking.packageName}) on ${booking.preferredDate} at ${booking.preferredTime} has been received. Status: ${booking.status}. Payment: ${booking.paymentStatus}. Amount: ₹${booking.amount}.`,
    html: wrapEmailLayout(
      'Puja Booking Confirmation',
      `<p>Namaste ${safeUserName},</p>
       <p>Your puja booking has been received with the following details:</p>
       <ul style="line-height:1.8;">
         <li><strong>Booking ID:</strong> ${safeBookingId}</li>
         <li><strong>Puja:</strong> ${safePujaName}</li>
         <li><strong>Package:</strong> ${safePackageName}</li>
         <li><strong>Mode:</strong> ${escapeHtml(booking.pujaModeLabel || 'Offline Puja')}</li>
         <li><strong>Preferred Date:</strong> ${safePreferredDate}</li>
         <li><strong>Preferred Time:</strong> ${safePreferredTime}</li>
         <li><strong>Booking Status:</strong> ${safeStatus}</li>
         <li><strong>Payment Method:</strong> ${safePaymentMethod}</li>
         ${paymentStatusHtml}
         <li><strong>Total Amount:</strong> ₹${safeAmount}</li>
       </ul>
       ${paymentStatusText ? `<p>${paymentStatusText}</p>` : ''}
       <p style="margin:20px 0;">
         <a href="${paymentUrl}" style="display:inline-block; background:#E87516; color:#FFFFFF; padding:12px 22px; text-decoration:none; border-radius:8px; font-weight:bold;">
           View Booking Details
         </a>
       </p>
       <p style="font-size:12px; color:#665045;">Track your booking anytime from your Devotee Dashboard under <strong>My Bookings</strong>.</p>`
    ),
  });
}

/**
 * Admin new Puja booking alert email.
 */
export async function sendAdminPujaBookingAlertEmail({ to, booking }) {
  const safeBookingId = escapeHtml(booking.bookingId);
  const safeUserName = escapeHtml(booking.userName);
  const safeUserEmail = escapeHtml(booking.devoteeDetails?.email || booking.userEmail || '');
  const safeUserMobile = escapeHtml(booking.devoteeDetails?.mobile || booking.userMobile || '');
  const safePujaName = escapeHtml(booking.pujaName);
  const safePackageName = escapeHtml(booking.packageName);
  const safePreferredDate = escapeHtml(booking.preferredDate);
  const safePreferredTime = escapeHtml(booking.preferredTime);
  const safePaymentMethod = escapeHtml(booking.paymentMethodLabel || booking.paymentMethod);
  const safePaymentStatus = escapeHtml(booking.paymentStatus);
  const safeAmount = escapeHtml(String(booking.amount));
  const adminUrl = `${env.siteUrl}/admin/bookings`;

  return sendEmail({
    to,
    subject: `New Puja Booking Received — ${booking.bookingId}`,
    text: `New puja booking ${booking.bookingId} from ${booking.userName} for ${booking.pujaName}. Date: ${booking.preferredDate} ${booking.preferredTime}. Payment: ${booking.paymentStatus}. Amount: ₹${booking.amount}.`,
    html: wrapEmailLayout(
      'New Puja Booking Received',
      `<p>A new puja booking has been submitted by a devotee:</p>
       <ul style="line-height:1.8;">
         <li><strong>Booking ID:</strong> ${safeBookingId}</li>
         <li><strong>Customer Name:</strong> ${safeUserName}</li>
         <li><strong>Customer Email:</strong> ${safeUserEmail}</li>
         <li><strong>Customer Mobile:</strong> ${safeUserMobile}</li>
         <li><strong>Puja:</strong> ${safePujaName}</li>
         <li><strong>Package:</strong> ${safePackageName}</li>
         <li><strong>Mode:</strong> ${escapeHtml(booking.pujaModeLabel || 'Offline Puja')}</li>
         <li><strong>Preferred Date:</strong> ${safePreferredDate}</li>
         <li><strong>Preferred Time:</strong> ${safePreferredTime}</li>
         <li><strong>Payment Method:</strong> ${safePaymentMethod}</li>
         <li><strong>Payment Status:</strong> ${safePaymentStatus}</li>
         <li><strong>Total Amount:</strong> ₹${safeAmount}</li>
       </ul>
       <p style="margin:20px 0;">
         <a href="${adminUrl}" style="display:inline-block; background:#E87516; color:#FFFFFF; padding:12px 22px; text-decoration:none; border-radius:8px; font-weight:bold;">
           View in Admin Dashboard
         </a>
       </p>`
    ),
  });
}

/**
 * User Puja booking status update email.
 */
export async function sendPujaStatusUpdateEmail({ to, booking, oldStatus, newStatus, note }) {
  const safeUserName = escapeHtml(booking.userName);
  const safeBookingId = escapeHtml(booking.bookingId);
  const safePujaName = escapeHtml(booking.pujaName);
  const safeNewStatus = escapeHtml(newStatus);
  const safeOldStatus = escapeHtml(oldStatus || '—');
  const safePreferredDate = escapeHtml(booking.preferredDate);
  const safePreferredTime = escapeHtml(booking.preferredTime);

  const statusSubjects = {
    CONFIRMED: `Your Puja Booking Has Been Confirmed — ${booking.bookingId}`,
    SCHEDULED: `Your Puja Has Been Scheduled — ${booking.bookingId}`,
    IN_PROGRESS: `Your Puja Service Is Now In Progress — ${booking.bookingId}`,
    COMPLETED: `Your Puja Service Has Been Completed — ${booking.bookingId}`,
    CANCELLED: `Your Puja Booking Has Been Cancelled — ${booking.bookingId}`,
    PENDING: `Your Puja Booking Status Update — ${booking.bookingId}`,
    UNDER_REVIEW: `Your Puja Booking Is Under Review — ${booking.bookingId}`,
    PANDIT_ASSIGNED: `A Pandit Has Been Assigned to Your Puja — ${booking.bookingId}`,
    PENDING_PAYMENT: `Your Puja Booking Awaits Payment — ${booking.bookingId}`,
    REJECTED: `Your Puja Booking Has Been Rejected — ${booking.bookingId}`,
  };

  const subject = statusSubjects[newStatus] || `Your Puja Booking Status Has Been Updated — ${booking.bookingId}`;

  let statusMessage = '';
  switch (newStatus) {
    case 'CONFIRMED':
      statusMessage = `Your puja booking for ${safePujaName} has been confirmed.`;
      break;
    case 'SCHEDULED':
      statusMessage = `Your puja has been scheduled for ${safePreferredDate} at ${safePreferredTime}.`;
      break;
    case 'IN_PROGRESS':
      statusMessage = `Your puja service is currently in progress.`;
      break;
    case 'COMPLETED':
      statusMessage = `Your puja service has been marked as completed.`;
      break;
    case 'CANCELLED':
      statusMessage = `Your puja booking has been cancelled. Please check your booking details or contact support if you need assistance.`;
      break;
    case 'PANDIT_ASSIGNED':
      statusMessage = `A pandit has been assigned to your puja.`;
      break;
    case 'REJECTED':
      statusMessage = `Unfortunately, your puja booking has been rejected. Please contact support for more details.`;
      break;
    default:
      statusMessage = `Your puja booking status has been updated to ${safeNewStatus}.`;
  }

  return sendEmail({
    to,
    subject,
    text: `Namaste ${booking.userName}, ${statusMessage} Booking ID: ${booking.bookingId}. ${note || ''}`,
    html: wrapEmailLayout(
      `Puja Booking Update — ${safeNewStatus}`,
      `<p>Namaste ${safeUserName},</p>
       <p>${statusMessage}</p>
       <ul style="line-height:1.8;">
         <li><strong>Booking ID:</strong> ${safeBookingId}</li>
         <li><strong>Puja:</strong> ${safePujaName}</li>
         <li><strong>Previous Status:</strong> ${safeOldStatus}</li>
         <li><strong>New Status:</strong> <strong style="color:#701F27;">${safeNewStatus}</strong></li>
         <li><strong>Date:</strong> ${safePreferredDate}</li>
         <li><strong>Time:</strong> ${safePreferredTime}</li>
       </ul>
       ${note ? `<p style="font-size:13px; color:#35251D;"><strong>Note:</strong> ${escapeHtml(note)}</p>` : ''}
       <p style="margin:20px 0;">
         <a href="${env.siteUrl}/user/bookings" style="display:inline-block; background:#E87516; color:#FFFFFF; padding:12px 22px; text-decoration:none; border-radius:8px; font-weight:bold;">
           View Booking Details
         </a>
       </p>`
    ),
  });
}

/* ══════════════════════════════════════════════════════════════════════
   TAXI BOOKING EMAIL TEMPLATES
   ══════════════════════════════════════════════════════════════════════ */

/**
 * User Taxi booking confirmation email.
 */
export async function sendTaxiBookingConfirmationEmail({ to, booking }) {
  const safeBookingRef = escapeHtml(booking.bookingReference);
  const safeCustomerName = escapeHtml(booking.fullName);
  const safePickup = escapeHtml(booking.pickupLocation);
  const safeDrop = escapeHtml(booking.destination);
  const safeTravelDate = escapeHtml(booking.travelDate);
  const safePickupTime = escapeHtml(booking.pickupTime);
  const safeServiceType = escapeHtml(booking.serviceType);
  const safePassengerCount = escapeHtml(String(booking.passengerCount));
  const safeStatus = escapeHtml(booking.bookingStatus);

  return sendEmail({
    to,
    subject: `Your Taxi Booking Confirmation — ${booking.bookingReference}`,
    text: `Namaste ${booking.fullName}, your taxi booking ${booking.bookingReference} from ${booking.pickupLocation} to ${booking.destination} on ${booking.travelDate} at ${booking.pickupTime} has been received. Status: ${booking.bookingStatus}.`,
    html: wrapEmailLayout(
      'Taxi Booking Confirmation',
      `<p>Namaste ${safeCustomerName},</p>
       <p>Your local taxi booking has been received with the following details:</p>
       <ul style="line-height:1.8;">
         <li><strong>Booking Reference:</strong> ${safeBookingRef}</li>
         <li><strong>Service Type:</strong> ${safeServiceType}</li>
         <li><strong>Pickup Location:</strong> ${safePickup}</li>
         <li><strong>Destination:</strong> ${safeDrop}</li>
         <li><strong>Travel Date:</strong> ${safeTravelDate}</li>
         <li><strong>Pickup Time:</strong> ${safePickupTime}</li>
         <li><strong>Passengers:</strong> ${safePassengerCount}</li>
         <li><strong>Status:</strong> ${safeStatus}</li>
       </ul>
       <p style="margin:20px 0;">
         <a href="${env.siteUrl}/user/bookings" style="display:inline-block; background:#E87516; color:#FFFFFF; padding:12px 22px; text-decoration:none; border-radius:8px; font-weight:bold;">
           View Booking Details
         </a>
       </p>
       <p style="font-size:12px; color:#665045;">Our team will contact you shortly to confirm availability and fare details.</p>`
    ),
  });
}

/**
 * Admin new Taxi booking alert email.
 */
export async function sendAdminTaxiBookingAlertEmail({ to, booking }) {
  const safeBookingRef = escapeHtml(booking.bookingReference);
  const safeCustomerName = escapeHtml(booking.fullName);
  const safeCustomerEmail = escapeHtml(booking.email);
  const safeCustomerMobile = escapeHtml(booking.mobileNumber);
  const safePickup = escapeHtml(booking.pickupLocation);
  const safeDrop = escapeHtml(booking.destination);
  const safeTravelDate = escapeHtml(booking.travelDate);
  const safePickupTime = escapeHtml(booking.pickupTime);
  const safeServiceType = escapeHtml(booking.serviceType);
  const adminUrl = `${env.siteUrl}/admin/taxi-bookings`;

  return sendEmail({
    to,
    subject: `New Taxi Booking Received — ${booking.bookingReference}`,
    text: `New taxi booking ${booking.bookingReference} from ${booking.fullName}. Route: ${booking.pickupLocation} → ${booking.destination}. Date: ${booking.travelDate} ${booking.pickupTime}.`,
    html: wrapEmailLayout(
      'New Taxi Booking Received',
      `<p>A new local taxi booking has been submitted by a customer:</p>
       <ul style="line-height:1.8;">
         <li><strong>Booking Reference:</strong> ${safeBookingRef}</li>
         <li><strong>Customer Name:</strong> ${safeCustomerName}</li>
         <li><strong>Customer Email:</strong> ${safeCustomerEmail}</li>
         <li><strong>Customer Mobile:</strong> ${safeCustomerMobile}</li>
         <li><strong>Service Type:</strong> ${safeServiceType}</li>
         <li><strong>Pickup Location:</strong> ${safePickup}</li>
         <li><strong>Destination:</strong> ${safeDrop}</li>
         <li><strong>Travel Date:</strong> ${safeTravelDate}</li>
         <li><strong>Pickup Time:</strong> ${safePickupTime}</li>
         <li><strong>Passengers:</strong> ${escapeHtml(String(booking.passengerCount))}</li>
         <li><strong>Status:</strong> ${escapeHtml(booking.bookingStatus)}</li>
       </ul>
       <p style="margin:20px 0;">
         <a href="${adminUrl}" style="display:inline-block; background:#E87516; color:#FFFFFF; padding:12px 22px; text-decoration:none; border-radius:8px; font-weight:bold;">
           View in Admin Dashboard
         </a>
       </p>`
    ),
  });
}

/**
 * User Taxi booking status update email.
 */
export async function sendTaxiStatusUpdateEmail({ to, booking, oldStatus, newStatus, note }) {
  const safeBookingRef = escapeHtml(booking.bookingReference);
  const safeCustomerName = escapeHtml(booking.fullName);
  const safeNewStatus = escapeHtml(newStatus);
  const safeOldStatus = escapeHtml(oldStatus || '—');
  const safePickup = escapeHtml(booking.pickupLocation);
  const safeDrop = escapeHtml(booking.destination);
  const safeTravelDate = escapeHtml(booking.travelDate);
  const safePickupTime = escapeHtml(booking.pickupTime);

  const statusMessages = {
    CONFIRMED: `Your taxi booking has been confirmed.`,
    DRIVER_ASSIGNED: `A driver has been assigned to your taxi booking.`,
    SCHEDULED: `Your taxi is scheduled for ${safeTravelDate} at ${safePickupTime}.`,
    IN_PROGRESS: `Your taxi journey is now in progress.`,
    COMPLETED: `Your taxi journey has been completed.`,
    CANCELLED: `Your taxi booking has been cancelled.`,
    CONTACTED: `Our team has contacted you regarding your taxi booking.`,
    PENDING: `Your taxi booking status has been updated.`,
  };

  const statusSubjects = {
    CONFIRMED: `Your Taxi Booking Has Been Confirmed — ${booking.bookingReference}`,
    DRIVER_ASSIGNED: `Driver Assigned to Your Taxi — ${booking.bookingReference}`,
    SCHEDULED: `Your Taxi Has Been Scheduled — ${booking.bookingReference}`,
    IN_PROGRESS: `Your Taxi Journey Is In Progress — ${booking.bookingReference}`,
    COMPLETED: `Your Taxi Journey Has Been Completed — ${booking.bookingReference}`,
    CANCELLED: `Your Taxi Booking Has Been Cancelled — ${booking.bookingReference}`,
    CONTACTED: `Your Taxi Booking Has Been Contacted — ${booking.bookingReference}`,
    PENDING: `Your Taxi Booking Status Update — ${booking.bookingReference}`,
  };

  const subject = statusSubjects[newStatus] || `Your Taxi Booking Status Has Been Updated — ${booking.bookingReference}`;
  const statusMessage = statusMessages[newStatus] || `Your taxi booking status has been updated to ${safeNewStatus}.`;

  return sendEmail({
    to,
    subject,
    text: `Namaste ${booking.fullName}, ${statusMessage} Reference: ${booking.bookingReference}. ${note || ''}`,
    html: wrapEmailLayout(
      `Taxi Booking Update — ${safeNewStatus}`,
      `<p>Namaste ${safeCustomerName},</p>
       <p>${statusMessage}</p>
       <ul style="line-height:1.8;">
         <li><strong>Booking Reference:</strong> ${safeBookingRef}</li>
         <li><strong>Pickup:</strong> ${safePickup}</li>
         <li><strong>Destination:</strong> ${safeDrop}</li>
         <li><strong>Travel Date:</strong> ${safeTravelDate}</li>
         <li><strong>Pickup Time:</strong> ${safePickupTime}</li>
         <li><strong>Previous Status:</strong> ${safeOldStatus}</li>
         <li><strong>New Status:</strong> <strong style="color:#701F27;">${safeNewStatus}</strong></li>
       </ul>
       ${note ? `<p style="font-size:13px; color:#35251D;"><strong>Note:</strong> ${escapeHtml(note)}</p>` : ''}
       <p style="margin:20px 0;">
         <a href="${env.siteUrl}/user/bookings" style="display:inline-block; background:#E87516; color:#FFFFFF; padding:12px 22px; text-decoration:none; border-radius:8px; font-weight:bold;">
           View Booking Details
         </a>
       </p>`
    ),
  });
}

/* ══════════════════════════════════════════════════════════════════════
   LONG-DISTANCE CAB EMAIL TEMPLATES
   ══════════════════════════════════════════════════════════════════════ */

/**
 * User Long-Distance Cab booking confirmation email.
 */
export async function sendLongDistanceCabBookingConfirmationEmail({ to, booking }) {
  const safeBookingRef = escapeHtml(booking.bookingReference);
  const safeCustomerName = escapeHtml(booking.fullName);
  const safePickupCity = escapeHtml(booking.pickupCity);
  const safeDropCity = escapeHtml(booking.dropCity);
  const safePickupAddress = escapeHtml(booking.pickupAddress);
  const safeDropAddress = escapeHtml(booking.dropAddress);
  const safeJourneyDate = escapeHtml(booking.journeyDate);
  const safePickupTime = escapeHtml(booking.pickupTime);
  const safePassengerCount = escapeHtml(String(booking.passengerCount));
  const safeCabPreference = escapeHtml(booking.cabPreference);
  const safeStatus = escapeHtml(booking.bookingStatus);

  return sendEmail({
    to,
    subject: `Your Long-Distance Cab Booking Confirmation — ${booking.bookingReference}`,
    text: `Namaste ${booking.fullName}, your long-distance cab booking ${booking.bookingReference} from ${booking.pickupCity} to ${booking.dropCity} on ${booking.journeyDate} at ${booking.pickupTime} has been received. Status: ${booking.bookingStatus}.`,
    html: wrapEmailLayout(
      'Long-Distance Cab Booking Confirmation',
      `<p>Namaste ${safeCustomerName},</p>
       <p>Your long-distance cab booking has been received with the following details:</p>
       <ul style="line-height:1.8;">
         <li><strong>Booking Reference:</strong> ${safeBookingRef}</li>
         <li><strong>Pickup City:</strong> ${safePickupCity}</li>
         <li><strong>Drop City:</strong> ${safeDropCity}</li>
         <li><strong>Pickup Address:</strong> ${safePickupAddress}</li>
         <li><strong>Drop Address:</strong> ${safeDropAddress}</li>
         <li><strong>Journey Date:</strong> ${safeJourneyDate}</li>
         <li><strong>Pickup Time:</strong> ${safePickupTime}</li>
         <li><strong>Passengers:</strong> ${safePassengerCount}</li>
         <li><strong>Cab Preference:</strong> ${safeCabPreference}</li>
         <li><strong>Status:</strong> ${safeStatus}</li>
       </ul>
       <p style="margin:20px 0;">
         <a href="${env.siteUrl}/user/bookings" style="display:inline-block; background:#E87516; color:#FFFFFF; padding:12px 22px; text-decoration:none; border-radius:8px; font-weight:bold;">
           View Booking Details
         </a>
       </p>
       <p style="font-size:12px; color:#665045;">Our team will contact you shortly to confirm availability and fare details.</p>`
    ),
  });
}

/**
 * Admin new Long-Distance Cab booking alert email.
 */
export async function sendAdminLongDistanceCabBookingAlertEmail({ to, booking }) {
  const safeBookingRef = escapeHtml(booking.bookingReference);
  const safeCustomerName = escapeHtml(booking.fullName);
  const safeCustomerEmail = escapeHtml(booking.email);
  const safeCustomerMobile = escapeHtml(booking.mobileNumber);
  const safePickupCity = escapeHtml(booking.pickupCity);
  const safeDropCity = escapeHtml(booking.dropCity);
  const safePickupAddress = escapeHtml(booking.pickupAddress);
  const safeDropAddress = escapeHtml(booking.dropAddress);
  const safeJourneyDate = escapeHtml(booking.journeyDate);
  const safePickupTime = escapeHtml(booking.pickupTime);
  const safeCabPreference = escapeHtml(booking.cabPreference);
  const adminUrl = `${env.siteUrl}/admin/cab-bookings`;

  return sendEmail({
    to,
    subject: `New Long-Distance Cab Booking — ${booking.bookingReference}`,
    text: `New cab booking ${booking.bookingReference} from ${booking.fullName}. Route: ${booking.pickupCity} → ${booking.dropCity}. Date: ${booking.journeyDate} ${booking.pickupTime}.`,
    html: wrapEmailLayout(
      'New Long-Distance Cab Booking Received',
      `<p>A new long-distance cab booking has been submitted by a customer:</p>
       <ul style="line-height:1.8;">
         <li><strong>Booking Reference:</strong> ${safeBookingRef}</li>
         <li><strong>Customer Name:</strong> ${safeCustomerName}</li>
         <li><strong>Customer Email:</strong> ${safeCustomerEmail}</li>
         <li><strong>Customer Mobile:</strong> ${safeCustomerMobile}</li>
         <li><strong>Pickup City:</strong> ${safePickupCity}</li>
         <li><strong>Drop City:</strong> ${safeDropCity}</li>
         <li><strong>Pickup Address:</strong> ${safePickupAddress}</li>
         <li><strong>Drop Address:</strong> ${safeDropAddress}</li>
         <li><strong>Journey Date:</strong> ${safeJourneyDate}</li>
         <li><strong>Pickup Time:</strong> ${safePickupTime}</li>
         <li><strong>Passengers:</strong> ${escapeHtml(String(booking.passengerCount))}</li>
         <li><strong>Cab Preference:</strong> ${safeCabPreference}</li>
         <li><strong>Status:</strong> ${escapeHtml(booking.bookingStatus)}</li>
       </ul>
       <p style="margin:20px 0;">
         <a href="${adminUrl}" style="display:inline-block; background:#E87516; color:#FFFFFF; padding:12px 22px; text-decoration:none; border-radius:8px; font-weight:bold;">
           View in Admin Dashboard
         </a>
       </p>`
    ),
  });
}

/**
 * User Long-Distance Cab booking status update email.
 */
export async function sendLongDistanceCabStatusUpdateEmail({ to, booking, oldStatus, newStatus, note }) {
  const safeBookingRef = escapeHtml(booking.bookingReference);
  const safeCustomerName = escapeHtml(booking.fullName);
  const safeNewStatus = escapeHtml(newStatus);
  const safeOldStatus = escapeHtml(oldStatus || '—');
  const safePickupCity = escapeHtml(booking.pickupCity);
  const safeDropCity = escapeHtml(booking.dropCity);
  const safeJourneyDate = escapeHtml(booking.journeyDate);
  const safePickupTime = escapeHtml(booking.pickupTime);

  const statusMessages = {
    CONFIRMED: `Your long-distance cab booking has been confirmed.`,
    DRIVER_ASSIGNED: `A driver has been assigned to your cab booking.`,
    SCHEDULED: `Your cab journey is scheduled for ${safeJourneyDate} at ${safePickupTime}.`,
    IN_PROGRESS: `Your cab journey is now in progress.`,
    COMPLETED: `Your cab journey has been completed.`,
    CANCELLED: `Your cab booking has been cancelled.`,
    CONTACTED: `Our team has contacted you regarding your cab booking.`,
    PENDING: `Your cab booking status has been updated.`,
  };

  const statusSubjects = {
    CONFIRMED: `Your Long-Distance Cab Booking Has Been Confirmed — ${booking.bookingReference}`,
    DRIVER_ASSIGNED: `Driver Assigned to Your Cab — ${booking.bookingReference}`,
    SCHEDULED: `Your Long-Distance Cab Has Been Scheduled — ${booking.bookingReference}`,
    IN_PROGRESS: `Your Cab Journey Is In Progress — ${booking.bookingReference}`,
    COMPLETED: `Your Cab Journey Has Been Completed — ${booking.bookingReference}`,
    CANCELLED: `Your Long-Distance Cab Booking Has Been Cancelled — ${booking.bookingReference}`,
    CONTACTED: `Your Cab Booking Has Been Contacted — ${booking.bookingReference}`,
    PENDING: `Your Cab Booking Status Update — ${booking.bookingReference}`,
  };

  const subject = statusSubjects[newStatus] || `Your Long-Distance Cab Booking Status Has Been Updated — ${booking.bookingReference}`;
  const statusMessage = statusMessages[newStatus] || `Your cab booking status has been updated to ${safeNewStatus}.`;

  return sendEmail({
    to,
    subject,
    text: `Namaste ${booking.fullName}, ${statusMessage} Reference: ${booking.bookingReference}. ${note || ''}`,
    html: wrapEmailLayout(
      `Long-Distance Cab Booking Update — ${safeNewStatus}`,
      `<p>Namaste ${safeCustomerName},</p>
       <p>${statusMessage}</p>
       <ul style="line-height:1.8;">
         <li><strong>Booking Reference:</strong> ${safeBookingRef}</li>
         <li><strong>Pickup City:</strong> ${safePickupCity}</li>
         <li><strong>Drop City:</strong> ${safeDropCity}</li>
         <li><strong>Journey Date:</strong> ${safeJourneyDate}</li>
         <li><strong>Pickup Time:</strong> ${safePickupTime}</li>
         <li><strong>Previous Status:</strong> ${safeOldStatus}</li>
         <li><strong>New Status:</strong> <strong style="color:#701F27;">${safeNewStatus}</strong></li>
       </ul>
       ${note ? `<p style="font-size:13px; color:#35251D;"><strong>Note:</strong> ${escapeHtml(note)}</p>` : ''}
       <p style="margin:20px 0;">
         <a href="${env.siteUrl}/user/bookings" style="display:inline-block; background:#E87516; color:#FFFFFF; padding:12px 22px; text-decoration:none; border-radius:8px; font-weight:bold;">
           View Booking Details
         </a>
       </p>`
    ),
  });
}

/* ══════════════════════════════════════════════════════════════════════
   KUNDLI ADMIN ALERT EMAIL
   ══════════════════════════════════════════════════════════════════════ */

/**
 * Admin new Kundli request alert email.
 */
export async function sendAdminKundliRequestAlertEmail({ to, request }) {
  const safeRequestId = escapeHtml(request.requestId);
  const safeFirstName = escapeHtml(request.firstName);
  const safeLastName = escapeHtml(request.lastName);
  const safeEmail = escapeHtml(request.userId?.email || '');
  const safeAmount = escapeHtml(String(request.amount));
  const safePaymentStatus = escapeHtml(request.paymentStatus);
  const adminUrl = `${env.siteUrl}/admin/kundli`;

  return sendEmail({
    to,
    subject: `New Kundli Making Request Received — ${request.requestId}`,
    text: `New Kundli request ${request.requestId} from ${request.firstName} ${request.lastName}. Amount: ₹${request.amount}. Payment: ${request.paymentStatus}.`,
    html: wrapEmailLayout(
      'New Kundli Making Request Received',
      `<p>A new Janam Kundli making request has been submitted:</p>
       <ul style="line-height:1.8;">
         <li><strong>Request ID:</strong> ${safeRequestId}</li>
         <li><strong>Customer Name:</strong> ${safeFirstName} ${safeLastName}</li>
         <li><strong>Customer Email:</strong> ${safeEmail}</li>
         <li><strong>Date of Birth:</strong> ${escapeHtml(request.dateOfBirth)}</li>
         <li><strong>Birth Time:</strong> ${escapeHtml(request.birthTime)} ${escapeHtml(request.birthTimePeriod)}</li>
         <li><strong>Place of Birth:</strong> ${escapeHtml(request.placeOfBirth)}</li>
         <li><strong>Amount:</strong> ₹${safeAmount}</li>
         <li><strong>Payment Status:</strong> ${safePaymentStatus}</li>
        <p style="font-size:12px; color:#665045;">You may retry payment from your dashboard, or contact support if you believe this is an error.</p>`
     ),
  });
}

/* ══════════════════════════════════════════════════════════════════════════════════════════
   DONATION EMAIL TEMPLATES
   These templates are triggered only after verified Cashfree payment outcome.
   Never triggered at donation creation time.
   ═════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Donation - Payment Successful email.
 * Sent only after verified Cashfree PAID outcome.
 */
export async function sendDonationSuccessEmail({ to, donation, receipt }) {
  const safeDonorName = escapeHtml(`${donation.donor?.firstName || ''} ${donation.donor?.lastName || ''}`.trim() || 'Devotee');
  const safeDonationRef = escapeHtml(donation.donationReference || '—');
  const safeCategory = escapeHtml((donation.categorySnapshot?.nameEnglish || donation.categorySnapshot?.nameHindi || '—'));
  const safeAmount = escapeHtml(String(donation.amount || 0));
  const safeReceiptNumber = escapeHtml(donation.receiptNumber || '—');
  const safePaymentDate = escapeHtml(donation.paymentCompletedAt ? new Date(donation.paymentCompletedAt).toLocaleString('en-IN') : '—');
  const safeTransactionRef = escapeHtml(donation.cashfreePaymentId || donation.cashfreeOrderId || '—');
  const safeMessage = escapeHtml(donation.message || '—');
  const receiptUrl = receipt?.token
    ? `${env.backendUrl.replace(/\/$/, '')}/api/v1/donation/receipt/${encodeURIComponent(receipt.token)}`
    : '';

  return sendEmail({
    to,
    subject: 'Thank You for Your Donation – UJJAYINI PUJA',
    text: `Namaste ${safeDonorName}, thank you for your donation of ₹${safeAmount} for ${safeCategory}. Your donation reference is ${safeDonationRef}. Payment status: Successful. Receipt number: ${safeReceiptNumber}. Payment date: ${safePaymentDate}. Transaction: ${safeTransactionRef}.`,
    html: wrapEmailLayout(
      'Thank You for Your Donation',
      `<p>Namaste ${safeDonorName},</p>
       <p>Thank you for your generous contribution to Ujjain Puja. Your donation has been received and verified.</p>
       <ul style="line-height:1.8;">
         <li><strong>Donation Reference:</strong> ${safeDonationRef}</li>
         <li><strong>Category:</strong> ${safeCategory}</li>
         <li><strong>Amount Paid:</strong> ₹${safeAmount}</li>
         <li><strong>Payment Status:</strong> <strong style="color:#15803d;">Successful</strong></li>
         <li><strong>Receipt Number:</strong> ${safeReceiptNumber}</li>
         <li><strong>Transaction Reference:</strong> ${safeTransactionRef}</li>
         <li><strong>Payment Date:</strong> ${safePaymentDate}</li>
         ${safeMessage !== '—' ? `<li><strong>Your Message:</strong> ${safeMessage}</li>` : ''}
       </ul>
       ${receiptUrl ? `<p style="margin:20px 0;"><a href="${receiptUrl}" style="display:inline-block; background:#E87516; color:#FFFFFF; padding:12px 22px; text-decoration:none; border-radius:8px; font-weight:bold;">Download Donation Receipt</a></p>` : ''}
       <p style="font-size:12px; color:#665045;">आपके सहयोग एवं दान के लिए हृदय से धन्यवाद।<br/>
       Thank you for your generous contribution.</p>
       <p style="font-size:11px; color:#665045;">This receipt is an acknowledgement of your donation. It does not constitute a tax exemption certificate unless the organization has the required legal registration and authorization.</p>`
    ),
  });
}

/**
 * Donation - Payment Failed email.
 * Sent only after verified Cashfree FAILED/CANCELLED outcome.
 */
export async function sendDonationFailedEmail({ to, donation, reason }) {
  const safeDonorName = escapeHtml(`${donation.donor?.firstName || ''} ${donation.donor?.lastName || ''}`.trim() || 'Devotee');
  const safeDonationRef = escapeHtml(donation.donationReference || '—');
  const safeCategory = escapeHtml((donation.categorySnapshot?.nameEnglish || donation.categorySnapshot?.nameHindi || '—'));
  const safeAmount = escapeHtml(String(donation.amount || 0));
  const safeReason = escapeHtml(reason || 'Payment was not completed.');
  const safeTransactionRef = escapeHtml(donation.cashfreeOrderId || '—');
  const retryUrl = `${env.siteUrl || env.frontendUrl || ''}/donation/failed?reference=${encodeURIComponent(donation.donationReference || '')}`;

  return sendEmail({
    to,
    subject: `Payment Failed – Your Donation — ${safeDonationRef}`,
    text: `Namaste ${safeDonorName}, your donation of ₹${safeAmount} for ${safeCategory} (${safeDonationRef}) has failed. Reason: ${safeReason}.`,
    html: wrapEmailLayout(
      'Payment Failed – Donation',
      `<p>Namaste ${safeDonorName},</p>
       <p>Your Cashfree payment for donation <strong>${safeDonationRef}</strong> was <strong>not successful</strong>. Your donation record exists, but payment was unsuccessful:</p>
       <ul style="line-height:1.8;">
         <li><strong>Donation Reference:</strong> ${safeDonationRef}</li>
         <li><strong>Category:</strong> ${safeCategory}</li>
         <li><strong>Amount:</strong> ₹${safeAmount}</li>
         <li><strong>Payment Status:</strong> <strong style="color:#dc2626;">Failed</strong></li>
         <li><strong>Transaction Reference:</strong> ${safeTransactionRef}</li>
         <li><strong>Reason:</strong> ${safeReason}</li>
       </ul>
       <p style="margin:20px 0;"><a href="${retryUrl}" style="display:inline-block; background:#E87516; color:#FFFFFF; padding:12px 22px; text-decoration:none; border-radius:8px; font-weight:bold;">Retry Payment</a></p>
       <p style="font-size:12px; color:#665045;">You may retry payment using the link above, or contact support if you believe this is an error.</p>`
    ),
  });
}

/**
 * Admin - New Donation alert email.
 */
export async function sendAdminDonationAlertEmail({ to, donation }) {
  const safeDonationRef = escapeHtml(donation.donationReference || '—');
  const safeDonorName = escapeHtml(`${donation.donor?.firstName || ''} ${donation.donor?.lastName || ''}`.trim() || 'Devotee');
  const safeDonorEmail = escapeHtml(donation.donor?.email || '');
  const safeDonorMobile = escapeHtml(donation.donor?.mobile || '');
  const safeCategory = escapeHtml((donation.categorySnapshot?.nameEnglish || donation.categorySnapshot?.nameHindi || '—'));
  const safeAmount = escapeHtml(String(donation.amount || 0));
  const adminUrl = `${env.siteUrl || env.frontendUrl || ''}/admin/donations`;

  return sendEmail({
    to,
    subject: `New Donation Received — ${safeDonationRef}`,
    text: `New donation ${safeDonationRef} from ${safeDonorName} for ${safeCategory}. Amount: ₹${safeAmount}. Payment: Pending.`,
    html: wrapEmailLayout(
      'New Donation Received',
      `<p>A new donation has been submitted by a devotee:</p>
       <ul style="line-height:1.8;">
         <li><strong>Donation Reference:</strong> ${safeDonationRef}</li>
         <li><strong>Donor Name:</strong> ${safeDonorName}</li>
         <li><strong>Donor Email:</strong> ${safeDonorEmail}</li>
         <li><strong>Donor Mobile:</strong> ${safeDonorMobile}</li>
         <li><strong>Category:</strong> ${safeCategory}</li>
         <li><strong>Amount:</strong> ₹${safeAmount}</li>
         <li><strong>Payment Status:</strong> Pending</li>
       </ul>
       <p style="margin:20px 0;"><a href="${adminUrl}" style="display:inline-block; background:#E87516; color:#FFFFFF; padding:12px 22px; text-decoration:none; border-radius:8px; font-weight:bold;">View in Admin Dashboard</a></p>`
    ),
  });
}

/**
 * Admin - Donation Payment Success alert email.
 */
export async function sendAdminDonationPaymentSuccessEmail({ to, donation }) {
  const safeDonationRef = escapeHtml(donation.donationReference || '—');
  const safeDonorName = escapeHtml(`${donation.donor?.firstName || ''} ${donation.donor?.lastName || ''}`.trim() || 'Devotee');
  const safeCategory = escapeHtml((donation.categorySnapshot?.nameEnglish || donation.categorySnapshot?.nameHindi || '—'));
  const safeAmount = escapeHtml(String(donation.amount || 0));
  const safeReceiptNumber = escapeHtml(donation.receiptNumber || '—');
  const safeTransactionRef = escapeHtml(donation.cashfreePaymentId || donation.cashfreeOrderId || '—');
  const adminUrl = `${env.siteUrl || env.frontendUrl || ''}/admin/donations`;

  return sendEmail({
    to,
    subject: `Donation Payment Verified — ${safeDonationRef}`,
    text: `Donation payment of ₹${safeAmount} for ${safeCategory} (${safeDonationRef}) has been verified. Receipt: ${safeReceiptNumber}.`,
    html: wrapEmailLayout(
      'Donation Payment Verified',
      `<p>A donation payment has been <strong>verified successfully</strong>:</p>
       <ul style="line-height:1.8;">
         <li><strong>Donation Reference:</strong> ${safeDonationRef}</li>
         <li><strong>Donor Name:</strong> ${safeDonorName}</li>
         <li><strong>Category:</strong> ${safeCategory}</li>
         <li><strong>Amount Paid:</strong> ₹${safeAmount}</li>
         <li><strong>Payment Status:</strong> <strong style="color:#15803d;">Successful</strong></li>
         <li><strong>Receipt Number:</strong> ${safeReceiptNumber}</li>
         <li><strong>Transaction Reference:</strong> ${safeTransactionRef}</li>
       </ul>
       <p style="margin:20px 0;"><a href="${adminUrl}" style="display:inline-block; background:#E87516; color:#FFFFFF; padding:12px 22px; text-decoration:none; border-radius:8px; font-weight:bold;">View in Admin Dashboard</a></p>`
    ),
  });
}

/* ══════════════════════════════════════════════════════════════════════════════════════
   PAYMENT-AWARE EMAIL TEMPLATES
   These templates are triggered only after Cashfree payment outcome is verified.
   Never triggered at booking/request creation time.
   ═════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Puja Booking - Payment Successful email.
 * Sent only after verified Cashfree PAID outcome.
 */
export async function sendPujaPaymentSuccessEmail({ to, booking, payment }) {
  const safeUserName = escapeHtml(booking.userName);
  const safeBookingId = escapeHtml(booking.bookingId);
  const safePujaName = escapeHtml(booking.pujaName);
  const safePackageName = escapeHtml(booking.packageName);
  const safePreferredDate = escapeHtml(booking.preferredDate);
  const safePreferredTime = escapeHtml(booking.preferredTime);
  const safeAmount = escapeHtml(String(booking.amount));
  const safePaymentId = escapeHtml(payment.cfPaymentId || payment.transactionReference || payment.orderId);
  const safeOrderId = escapeHtml(payment.orderId);
  const paidAt = payment.paidAt ? new Date(payment.paidAt).toLocaleString() : '';
  const paymentUrl = `${env.siteUrl}/user/bookings`;

  return sendEmail({
    to,
    subject: `Payment Successful – Your Puja Booking is Confirmed — ${booking.bookingId}`,
    text: `Namaste ${booking.userName}, your payment of ₹${booking.amount} for puja booking ${booking.bookingId} (${booking.pujaName}) has been verified successfully. Booking is now confirmed. Transaction: ${safePaymentId}.`,
    html: wrapEmailLayout(
      'Payment Successful – Puja Booking Confirmed',
      `<p>Namaste ${safeUserName},</p>
       <p>Your Cashfree payment has been <strong>verified successfully</strong>. Your puja booking is now <strong>confirmed</strong>:</p>
       <ul style="line-height:1.8;">
         <li><strong>Booking ID:</strong> ${safeBookingId}</li>
         <li><strong>Puja:</strong> ${safePujaName}</li>
         <li><strong>Package:</strong> ${safePackageName}</li>
         <li><strong>Mode:</strong> ${escapeHtml(booking.pujaModeLabel || 'Offline Puja')}</li>
         <li><strong>Preferred Date:</strong> ${safePreferredDate}</li>
         <li><strong>Preferred Time:</strong> ${safePreferredTime}</li>
         <li><strong>Booking Status:</strong> <strong style="color:#15803d;">Confirmed</strong></li>
         <li><strong>Payment Status:</strong> <strong style="color:#15803d;">Successful</strong></li>
         <li><strong>Amount Paid:</strong> ₹${safeAmount}</li>
         <li><strong>Transaction ID:</strong> ${safePaymentId}</li>
         <li><strong>Cashfree Order ID:</strong> ${safeOrderId}</li>
         ${paidAt ? `<li><strong>Paid At:</strong> ${escapeHtml(paidAt)}</li>` : ''}
       </ul>
       <p style="margin:20px 0;">
         <a href="${paymentUrl}" style="display:inline-block; background:#E87516; color:#FFFFFF; padding:12px 22px; text-decoration:none; border-radius:8px; font-weight:bold;">
           View Booking Details
         </a>
       </p>
       <p style="font-size:12px; color:#665045;">Track your booking anytime from your Devotee Dashboard under <strong>My Bookings</strong>.</p>`
    ),
  });
}

/**
 * Puja Booking - Payment Failed email.
 * Sent only after verified Cashfree FAILED/CANCELLED outcome.
 */
export async function sendPujaPaymentFailedEmail({ to, booking, payment, reason }) {
  const safeUserName = escapeHtml(booking.userName);
  const safeBookingId = escapeHtml(booking.bookingId);
  const safePujaName = escapeHtml(booking.pujaName);
  const safePackageName = escapeHtml(booking.packageName);
  const safePreferredDate = escapeHtml(booking.preferredDate);
  const safePreferredTime = escapeHtml(booking.preferredTime);
  const safeAmount = escapeHtml(String(booking.amount));
  const safePaymentId = escapeHtml(payment.cfPaymentId || payment.transactionReference || payment.orderId);
  const safeOrderId = escapeHtml(payment.orderId);
  const safeReason = escapeHtml(reason || 'Payment was not completed.');
  const paymentUrl = `${env.siteUrl}/user/bookings`;

  return sendEmail({
    to,
    subject: `Payment Failed – Your Puja Booking — ${booking.bookingId}`,
    text: `Namaste ${booking.userName}, your payment of ₹${booking.amount} for puja booking ${booking.bookingId} (${booking.pujaName}) has failed. Reason: ${safeReason}. Your booking record exists but payment was unsuccessful.`,
    html: wrapEmailLayout(
      'Payment Failed – Puja Booking',
      `<p>Namaste ${safeUserName},</p>
       <p>Your Cashfree payment for puja booking <strong>${safeBookingId}</strong> was <strong>not successful</strong>. Your booking record exists, but payment was unsuccessful:</p>
       <ul style="line-height:1.8;">
         <li><strong>Booking ID:</strong> ${safeBookingId}</li>
         <li><strong>Puja:</strong> ${safePujaName}</li>
         <li><strong>Package:</strong> ${safePackageName}</li>
         <li><strong>Mode:</strong> ${escapeHtml(booking.pujaModeLabel || 'Offline Puja')}</li>
         <li><strong>Preferred Date:</strong> ${safePreferredDate}</li>
         <li><strong>Preferred Time:</strong> ${safePreferredTime}</li>
         <li><strong>Booking Status:</strong> ${escapeHtml(booking.status)}</li>
         <li><strong>Payment Status:</strong> <strong style="color:#dc2626;">Failed</strong></li>
         <li><strong>Amount:</strong> ₹${safeAmount}</li>
         <li><strong>Transaction Reference:</strong> ${safePaymentId}</li>
         <li><strong>Cashfree Order ID:</strong> ${safeOrderId}</li>
         <li><strong>Reason:</strong> ${safeReason}</li>
       </ul>
       <p style="margin:20px 0;">
         <a href="${paymentUrl}" style="display:inline-block; background:#E87516; color:#FFFFFF; padding:12px 22px; text-decoration:none; border-radius:8px; font-weight:bold;">
           View Booking Details
         </a>
       </p>
       <p style="font-size:12px; color:#665045;">You may retry payment from your dashboard, or contact support if you believe this is an error.</p>`
    ),
  });
}

/**
 * Kundli Request - Payment Successful email.
 * Sent only after verified Cashfree PAID outcome.
 */
export async function sendKundliPaymentSuccessEmail({ to, request, payment }) {
  const safeFirstName = escapeHtml(request.firstName);
  const safeLastName = escapeHtml(request.lastName);
  const safeRequestId = escapeHtml(request.requestId);
  const safeAmount = escapeHtml(String(request.amount));
  const safeCurrency = escapeHtml(request.currency || 'INR');
  const safePaymentId = escapeHtml(payment.cfPaymentId || payment.transactionReference || payment.orderId);
  const safeOrderId = escapeHtml(payment.orderId);
  const paidAt = payment.paidAt ? new Date(payment.paidAt).toLocaleString() : '';
  const requestUrl = `${env.siteUrl}/user/kundli-requests`;

  return sendEmail({
    to,
    subject: `Payment Successful – Your Kundli Request is Confirmed — ${request.requestId}`,
    text: `Namaste ${request.firstName} ${request.lastName}, your payment of ₹${request.amount} INR for Kundli request ${request.requestId} has been verified successfully. Your request is now queued. Transaction: ${safePaymentId}.`,
    html: wrapEmailLayout(
      'Payment Successful – Kundli Request Confirmed',
      `<p>Namaste ${safeFirstName} ${safeLastName},</p>
       <p>Your Cashfree payment has been <strong>verified successfully</strong>. Your Janam Kundli request is now <strong>queued</strong> with our team:</p>
       <ul style="line-height:1.8;">
         <li><strong>Request ID:</strong> ${safeRequestId}</li>
         <li><strong>Amount Paid:</strong> ₹${safeAmount} ${safeCurrency}</li>
         <li><strong>Payment Status:</strong> <strong style="color:#15803d;">Successful</strong></li>
         <li><strong>Transaction ID:</strong> ${safePaymentId}</li>
         <li><strong>Cashfree Order ID:</strong> ${safeOrderId}</li>
         <li><strong>Request Status:</strong> ${escapeHtml(request.requestStatus)}</li>
         ${paidAt ? `<li><strong>Paid At:</strong> ${escapeHtml(paidAt)}</li>` : ''}
       </ul>
       <p style="margin:20px 0;">
         <a href="${requestUrl}" style="display:inline-block; background:#E87516; color:#FFFFFF; padding:12px 22px; text-decoration:none; border-radius:8px; font-weight:bold;">
           Track Request Status
         </a>
       </p>
       <p style="font-size:12px; color:#665045;">You can track progress anytime from your Devotee Dashboard under <strong>My Kundli Requests</strong>.</p>`
    ),
  });
}

/**
 * Kundli Request - Payment Failed email.
 * Sent only after verified Cashfree FAILED/CANCELLED outcome.
 */
export async function sendKundliPaymentFailedEmail({ to, request, payment, reason }) {
  const safeFirstName = escapeHtml(request.firstName);
  const safeLastName = escapeHtml(request.lastName);
  const safeRequestId = escapeHtml(request.requestId);
  const safeAmount = escapeHtml(String(request.amount));
  const safeCurrency = escapeHtml(request.currency || 'INR');
  const safePaymentId = escapeHtml(payment.cfPaymentId || payment.transactionReference || payment.orderId);
  const safeOrderId = escapeHtml(payment.orderId);
  const safeReason = escapeHtml(reason || 'Payment was not completed.');
  const requestUrl = `${env.siteUrl}/user/kundli-requests`;

  return sendEmail({
    to,
    subject: `Payment Failed – Your Kundli Request — ${request.requestId}`,
    text: `Namaste ${request.firstName} ${request.lastName}, your payment of ₹${request.amount} INR for Kundli request ${request.requestId} has failed. Reason: ${safeReason}. Your request record exists but payment was unsuccessful.`,
    html: wrapEmailLayout(
      'Payment Failed – Kundli Request',
      `<p>Namaste ${safeFirstName} ${safeLastName},</p>
       <p>Your Cashfree payment for Kundli request <strong>${safeRequestId}</strong> was <strong>not successful</strong>. Your request record exists, but payment was unsuccessful:</p>
       <ul style="line-height:1.8;">
         <li><strong>Request ID:</strong> ${safeRequestId}</li>
         <li><strong>Amount:</strong> ₹${safeAmount} ${safeCurrency}</li>
         <li><strong>Payment Status:</strong> <strong style="color:#dc2626;">Failed</strong></li>
         <li><strong>Transaction Reference:</strong> ${safePaymentId}</li>
         <li><strong>Cashfree Order ID:</strong> ${safeOrderId}</li>
         <li><strong>Request Status:</strong> ${escapeHtml(request.requestStatus)}</li>
         <li><strong>Reason:</strong> ${safeReason}</li>
       </ul>
       <p style="margin:20px 0;">
         <a href="${requestUrl}" style="display:inline-block; background:#E87516; color:#FFFFFF; padding:12px 22px; text-decoration:none; border-radius:8px; font-weight:bold;">
           Retry Payment
         </a>
       </p>
       <p style="font-size:12px; color:#665045;">You may retry payment from your dashboard, or contact support if you believe this is an error.</p>`
    ),
  });
}

