import { NewsletterSubscriber } from '../models/NewsletterSubscriber.js';
import { badRequest, conflict, notFound } from '../utils/ApiError.js';
import {
  NEWSLETTER_MESSAGES,
  NEWSLETTER_STATUSES,
  buildSubscribersCsv,
  escapeRegex,
  formatAdminSubscriber,
  generateUnsubscribeToken,
  hashUnsubscribeToken,
  isDuplicateKeyError,
  isValidNewsletterEmail,
  normalizeNewsletterEmail,
} from './newsletterRules.js';

/**
 * Subscribe a normalized email address from the website footer.
 * Never silently reactivates an UNSUBSCRIBED record and never creates duplicates.
 */
export async function subscribeNewsletterEmail(rawEmail) {
  const email = normalizeNewsletterEmail(rawEmail);
  if (!email) {
    throw badRequest(NEWSLETTER_MESSAGES.EMPTY_EMAIL, 'EMPTY_EMAIL');
  }
  if (!isValidNewsletterEmail(email)) {
    throw badRequest(NEWSLETTER_MESSAGES.INVALID_EMAIL, 'INVALID_EMAIL');
  }

  const existing = await NewsletterSubscriber.findOne({ email }).select('_id email status').lean();
  if (existing) {
    throw conflict(NEWSLETTER_MESSAGES.DUPLICATE, 'EMAIL_ALREADY_EXISTS');
  }

  const rawToken = generateUnsubscribeToken();
  const unsubscribeTokenHash = hashUnsubscribeToken(rawToken);

  try {
    const subscriber = await NewsletterSubscriber.create({
      email,
      status: 'ACTIVE',
      subscribedAt: new Date(),
      unsubscribedAt: null,
      source: 'FOOTER',
      unsubscribeTokenHash,
    });

    return {
      subscriber: formatAdminSubscriber(subscriber),
      // Token is only returned once on creation if caller chooses to persist/deliver it later
      message: NEWSLETTER_MESSAGES.SUBSCRIBED,
    };
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw conflict(NEWSLETTER_MESSAGES.DUPLICATE, 'EMAIL_ALREADY_EXISTS');
    }
    throw err;
  }
}

/**
 * Unsubscribe via cryptographically random token (never MongoDB _id).
 */
export async function unsubscribeByToken(rawToken) {
  if (typeof rawToken !== 'string' || !/^[a-f0-9]{64}$/i.test(rawToken.trim())) {
    throw badRequest(NEWSLETTER_MESSAGES.INVALID_TOKEN, 'INVALID_UNSUBSCRIBE_TOKEN');
  }
  const tokenHash = hashUnsubscribeToken(rawToken);
  const subscriber = await NewsletterSubscriber.findOne({ unsubscribeTokenHash: tokenHash }).select(
    '+unsubscribeTokenHash'
  );
  if (!subscriber) {
    throw notFound(NEWSLETTER_MESSAGES.INVALID_TOKEN, 'INVALID_UNSUBSCRIBE_TOKEN');
  }
  if (subscriber.status === 'UNSUBSCRIBED') {
    return { message: NEWSLETTER_MESSAGES.ALREADY_UNSUBSCRIBED, status: 'UNSUBSCRIBED' };
  }

  subscriber.status = 'UNSUBSCRIBED';
  subscriber.unsubscribedAt = new Date();
  await subscriber.save();

  return { message: NEWSLETTER_MESSAGES.UNSUBSCRIBED, status: 'UNSUBSCRIBED' };
}

function buildAdminFilter({ search = '', status = 'ALL' }) {
  const filter = {};
  if (status && status !== 'ALL' && NEWSLETTER_STATUSES.includes(String(status).toUpperCase())) {
    filter.status = String(status).toUpperCase();
  }
  const safeSearch = String(search || '').trim();
  if (safeSearch) {
    filter.email = new RegExp(escapeRegex(safeSearch.toLowerCase()), 'i');
  }
  return filter;
}

export async function listSubscribersForAdmin({
  search = '',
  status = 'ALL',
  page = 1,
  limit = 20,
}) {
  const safePage = Math.max(1, Number.parseInt(String(page), 10) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(String(limit), 10) || 20));
  const filter = buildAdminFilter({ search, status });

  const [items, totalFiltered, summaryRows] = await Promise.all([
    NewsletterSubscriber.find(filter)
      .sort({ subscribedAt: -1, createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
    NewsletterSubscriber.countDocuments(filter),
    NewsletterSubscriber.aggregate([
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  const counts = { total: 0, active: 0, unsubscribed: 0 };
  for (const row of summaryRows) {
    counts.total += row.count;
    if (row._id === 'ACTIVE') counts.active = row.count;
    if (row._id === 'UNSUBSCRIBED') counts.unsubscribed = row.count;
  }

  return {
    data: items.map(formatAdminSubscriber),
    meta: {
      page: safePage,
      limit: safeLimit,
      total: totalFiltered,
      totalPages: Math.max(1, Math.ceil(totalFiltered / safeLimit)),
      summary: counts,
    },
  };
}

export async function getSubscriberForAdminById(id) {
  const doc = await NewsletterSubscriber.findById(id).lean();
  if (!doc) throw notFound('Newsletter subscriber not found.', 'SUBSCRIBER_NOT_FOUND');
  return formatAdminSubscriber(doc);
}

export async function updateSubscriberStatusByAdmin(id, nextStatus) {
  const status = String(nextStatus || '').trim().toUpperCase();
  if (!NEWSLETTER_STATUSES.includes(status)) {
    throw badRequest('Invalid subscription status. Use ACTIVE or UNSUBSCRIBED.', 'INVALID_STATUS');
  }

  const doc = await NewsletterSubscriber.findById(id);
  if (!doc) throw notFound('Newsletter subscriber not found.', 'SUBSCRIBER_NOT_FOUND');

  doc.status = status;
  if (status === 'UNSUBSCRIBED') {
    doc.unsubscribedAt = new Date();
  } else {
    doc.unsubscribedAt = null;
    if (!doc.subscribedAt) doc.subscribedAt = new Date();
  }

  await doc.save();
  return formatAdminSubscriber(doc);
}

export async function deleteSubscriberByAdmin(id) {
  const doc = await NewsletterSubscriber.findByIdAndDelete(id).lean();
  if (!doc) throw notFound('Newsletter subscriber not found.', 'SUBSCRIBER_NOT_FOUND');
  return { deletedId: String(doc._id) };
}

export async function exportSubscribersCsvForAdmin({ search = '', status = 'ALL' }) {
  const filter = buildAdminFilter({ search, status });
  const records = await NewsletterSubscriber.find(filter)
    .sort({ subscribedAt: -1, createdAt: -1 })
    .limit(10000)
    .lean();
  return buildSubscribersCsv(records);
}
