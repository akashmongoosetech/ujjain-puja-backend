import crypto from 'crypto';

export const NEWSLETTER_STATUSES = ['ACTIVE', 'UNSUBSCRIBED'];
export const NEWSLETTER_SOURCES = ['FOOTER'];

export const NEWSLETTER_MESSAGES = {
  SUBSCRIBED:
    'Thank you for subscribing! You have been successfully added to our newsletter.',
  DUPLICATE: 'This email address already exists in our subscriber list.',
  INVALID_EMAIL: 'Please enter a valid email address.',
  EMPTY_EMAIL: 'Please enter your email address.',
  GENERIC_ERROR: 'Something went wrong. Please try again later.',
  UNSUBSCRIBED: 'You have been unsubscribed from our newsletter.',
  INVALID_TOKEN: 'This unsubscribe link is invalid or has already been used.',
  ALREADY_UNSUBSCRIBED: 'This email address is already unsubscribed.',
};

const EMAIL_PATTERN =
  /^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9])?@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i;

export function normalizeNewsletterEmail(value) {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase();
}

export function isValidNewsletterEmail(value) {
  const email = normalizeNewsletterEmail(value);
  if (!email || email.length > 254) return false;
  if (email.includes('..')) return false;
  return EMAIL_PATTERN.test(email);
}

export function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function generateUnsubscribeToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function hashUnsubscribeToken(rawToken) {
  if (typeof rawToken !== 'string' || !rawToken.trim()) return '';
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
}

export function escapeCsvCell(value) {
  const str = String(value ?? '');
  const trimmed = str.replace(/\r?\n/g, ' ');
  // Guard against spreadsheet formula injection (CWE-1236)
  const neutralized = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function buildSubscribersCsv(records) {
  const header = ['Email', 'Status', 'Source', 'Subscribed At', 'Unsubscribed At']
    .map(escapeCsvCell)
    .join(',');
  const rows = (records || []).map((doc) =>
    [
      doc.email || '',
      doc.status || '',
      doc.source || 'FOOTER',
      doc.subscribedAt ? new Date(doc.subscribedAt).toISOString() : '',
      doc.unsubscribedAt ? new Date(doc.unsubscribedAt).toISOString() : '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [header, ...rows].join('\n');
}

export function formatAdminSubscriber(doc) {
  if (!doc) return null;
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  return {
    id: String(plain._id || plain.id || ''),
    email: plain.email,
    status: plain.status,
    source: plain.source || 'FOOTER',
    subscribedAt: plain.subscribedAt || plain.createdAt || null,
    unsubscribedAt: plain.unsubscribedAt || null,
    createdAt: plain.createdAt || null,
    updatedAt: plain.updatedAt || null,
  };
}

export function isDuplicateKeyError(err) {
  return Boolean(
    err &&
      (err.code === 11000 ||
        err.code === '11000' ||
        (typeof err.message === 'string' && err.message.includes('E11000')))
  );
}
