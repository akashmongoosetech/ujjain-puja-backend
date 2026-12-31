import {
  isSafeUrl,
  normalizeCommaList,
  sanitizePlainText,
  sanitizeRichHtml,
  stripHtmlToText,
} from '../utils/htmlSanitizer.js';
import { isValidSlug, slugifyText } from '../utils/slug.js';

export function buildPublicBlogUrl(slug, siteBaseUrl = '') {
  const base = String(siteBaseUrl || '').trim().replace(/\/$/, '');
  const path = `/blog/${encodeURIComponent(String(slug || '').trim())}`;
  return base ? `${base}${path}` : path;
}

export function resolveBlogSeo(blog = {}, siteBaseUrl = '') {
  const seo = blog.seo || {};
  const fallbackUrl = buildPublicBlogUrl(blog.slug || '', siteBaseUrl);

  const metaTitle = (seo.metaTitle || '').trim() || (blog.title || '').trim();
  const metaDescription = (seo.metaDescription || '').trim() || (blog.excerpt || '').trim();
  const canonicalUrl = (seo.canonicalUrl || '').trim() || fallbackUrl;
  const ogTitle = (seo.ogTitle || '').trim() || metaTitle;
  const ogDescription = (seo.ogDescription || '').trim() || metaDescription;
  const ogImageUrl = (seo.ogImageUrl || '').trim() || (blog.featuredImage || '').trim();
  const twitterTitle = (seo.twitterTitle || '').trim() || metaTitle;
  const twitterDescription = (seo.twitterDescription || '').trim() || metaDescription;
  const twitterImageUrl = (seo.twitterImageUrl || '').trim() || ogImageUrl || (blog.featuredImage || '').trim();
  const keywords = normalizeCommaList(seo.keywords);

  return {
    metaTitle,
    metaDescription,
    canonicalUrl,
    ogTitle,
    ogDescription,
    ogImageUrl,
    twitterTitle,
    twitterDescription,
    twitterImageUrl,
    keywords,
  };
}

export function validateOptionalUrl(raw, fieldLabel) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  if (!isSafeUrl(trimmed, { allowRelative: true, allowMailto: false })) {
    throw new Error(`${fieldLabel} must be a valid http(s) URL or relative path.`);
  }
  return trimmed;
}

export function sanitizeBlogPayload(raw = {}, { existingSlug = '' } = {}) {
  const title = sanitizePlainText(raw.title ?? '', 220);
  if (!title) {
    throw new Error('Blog title is required.');
  }

  const candidateSlug = raw.slug !== undefined && String(raw.slug).trim() !== ''
    ? slugifyText(raw.slug)
    : existingSlug || slugifyText(title);

  if (!candidateSlug || !isValidSlug(candidateSlug)) {
    throw new Error('Please provide a valid URL slug (lowercase letters, numbers, and hyphens).');
  }

  const excerpt = sanitizePlainText(raw.excerpt ?? '', 600);
  const content = sanitizeRichHtml(raw.content ?? '');

  const featuredImage = validateOptionalUrl(raw.featuredImage, 'Featured Image URL');
  const featuredImageAltText = sanitizePlainText(raw.featuredImageAltText ?? '', 240);

  const rawSections = Array.isArray(raw.sections) ? raw.sections : [];
  const sections = rawSections
    .map((sec) => {
      const heading = sanitizePlainText(sec?.heading ?? '', 220);
      const secContent = sanitizeRichHtml(sec?.content ?? '');
      const imageUrl = validateOptionalUrl(sec?.imageUrl, 'Section Image URL');
      const imageAltText = sanitizePlainText(sec?.imageAltText ?? '', 240);
      if (!heading && !stripHtmlToText(secContent) && !imageUrl) {
        return null;
      }
      if (!heading) {
        throw new Error('Each blog section must include a heading.');
      }
      return {
        heading,
        content: secContent,
        imageUrl,
        imageAltText,
      };
    })
    .filter(Boolean);

  const tags = normalizeCommaList(raw.tags);
  const category = sanitizePlainText(raw.category ?? 'Vedic Knowledge', 100) || 'Vedic Knowledge';
  const author = sanitizePlainText(raw.author ?? 'Ujjain Puja Editorial', 120) || 'Ujjain Puja Editorial';
  const isFeatured = Boolean(raw.isFeatured);

  const allowedStatuses = ['DRAFT', 'PUBLISHED', 'UNPUBLISHED'];
  const status = allowedStatuses.includes(String(raw.status || '').toUpperCase())
    ? String(raw.status).toUpperCase()
    : 'DRAFT';

  const rawSeo = raw.seo && typeof raw.seo === 'object' ? raw.seo : {};
  const seo = {
    metaTitle: sanitizePlainText(rawSeo.metaTitle ?? '', 160),
    metaDescription: sanitizePlainText(rawSeo.metaDescription ?? '', 320),
    canonicalUrl: validateOptionalUrl(rawSeo.canonicalUrl, 'Canonical URL'),
    ogTitle: sanitizePlainText(rawSeo.ogTitle ?? '', 160),
    ogDescription: sanitizePlainText(rawSeo.ogDescription ?? '', 320),
    ogImageUrl: validateOptionalUrl(rawSeo.ogImageUrl, 'OG Image URL'),
    twitterTitle: sanitizePlainText(rawSeo.twitterTitle ?? '', 160),
    twitterDescription: sanitizePlainText(rawSeo.twitterDescription ?? '', 320),
    twitterImageUrl: validateOptionalUrl(rawSeo.twitterImageUrl, 'Twitter Image URL'),
    keywords: normalizeCommaList(rawSeo.keywords),
  };

  return {
    title,
    slug: candidateSlug,
    excerpt,
    content,
    sections,
    featuredImage,
    featuredImageAltText,
    tags,
    category,
    author,
    isFeatured,
    status,
    seo,
  };
}

export function resolvePublishedAt(existingDoc, nextStatus) {
  if (nextStatus !== 'PUBLISHED') {
    return existingDoc?.publishedAt ?? null;
  }
  // Preserve original publication date when editing an already-published blog
  if (existingDoc?.publishedAt) {
    return existingDoc.publishedAt;
  }
  return new Date();
}

export function formatPublicBlog(doc, siteBaseUrl = '') {
  const plain = typeof doc?.toJSON === 'function' ? doc.toJSON() : { ...doc };
  const resolvedSeo = resolveBlogSeo(plain, siteBaseUrl);
  const wordCount = stripHtmlToText(
    [plain.content || '', ...(plain.sections || []).map((s) => s.content || '')].join(' ')
  )
    .split(/\s+/)
    .filter(Boolean).length;
  const readMinutes = Math.max(1, Math.round(wordCount / 200));

  return {
    id: plain.id || String(plain._id || ''),
    title: plain.title,
    slug: plain.slug,
    excerpt: plain.excerpt || '',
    content: plain.content || '',
    sections: Array.isArray(plain.sections) ? plain.sections : [],
    featuredImage: plain.featuredImage || '',
    featuredImageAltText: plain.featuredImageAltText || plain.title || '',
    tags: Array.isArray(plain.tags) ? plain.tags : [],
    category: plain.category || 'Vedic Knowledge',
    author: plain.author || 'Ujjain Puja Editorial',
    isFeatured: Boolean(plain.isFeatured),
    status: plain.status,
    seo: plain.seo || {},
    resolvedSeo,
    readTime: `${readMinutes} min read`,
    publishedAt: plain.publishedAt || null,
    createdAt: plain.createdAt || null,
    updatedAt: plain.updatedAt || null,
  };
}

export function formatPublicComment(doc) {
  const user = doc?.userId;
  const displayName = user
    ? [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.username || 'Devotee'
    : 'Devotee';

  return {
    id: doc._id ? doc._id.toString() : String(doc.id || ''),
    blogId: doc.blogId?._id ? doc.blogId._id.toString() : String(doc.blogId || ''),
    commenterName: displayName,
    commenterAvatar: user?.avatarUrl || '',
    comment: doc.comment,
    createdAt: doc.createdAt,
  };
}
