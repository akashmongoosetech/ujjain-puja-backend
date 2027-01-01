/**
 * Pure, zero-dependency SEO, AEO, GEO & AI Discovery rules.
 * Strictly JavaScript — safe for Node runtime, unit tests, and backend controllers.
 * Zero fabricated search volumes, rankings, traffic, or reviews.
 */

export const DEFAULT_SITE_URL = 'https://ujjayini-pooja.sosapient.in';

export const STATIC_INDEXABLE_ROUTES = [
  { path: '/', label: 'Homepage', changefreq: 'weekly', priority: 1.0 },
  { path: '/pujas', label: 'All Pujas Catalog', changefreq: 'weekly', priority: 0.9 },
  { path: '/puja-categories', label: 'Puja Categories', changefreq: 'weekly', priority: 0.8 },
  { path: '/kundli-making', label: 'Kundli Making Service', changefreq: 'monthly', priority: 0.9 },
  { path: '/taxi-booking', label: 'Taxi & Cab Booking Hub', changefreq: 'monthly', priority: 0.9 },
  { path: '/taxi-booking/ujjain-darshan', label: 'Ujjain Darshan Taxi', changefreq: 'monthly', priority: 0.85 },
  { path: '/taxi-booking/nalkheda-darshan', label: 'Nalkheda Darshan Taxi', changefreq: 'monthly', priority: 0.85 },
  { path: '/taxi-booking/omkareshwar-darshan', label: 'Omkareshwar Darshan Taxi', changefreq: 'monthly', priority: 0.85 },
  { path: '/taxi-booking/indore-visiting', label: 'Indore Visiting Taxi', changefreq: 'monthly', priority: 0.85 },
  { path: '/cab-booking', label: 'Long-Distance Cab Booking', changefreq: 'monthly', priority: 0.9 },
  { path: '/blog', label: 'Blog & Spiritual Guides', changefreq: 'weekly', priority: 0.85 },
  { path: '/testimonials', label: 'Customer Testimonials', changefreq: 'weekly', priority: 0.75 },
  { path: '/gallery', label: 'Sacred Gallery', changefreq: 'weekly', priority: 0.7 },
  { path: '/about', label: 'About Us', changefreq: 'monthly', priority: 0.65 },
  { path: '/contact', label: 'Contact Us', changefreq: 'monthly', priority: 0.7 },
  { path: '/faqs', label: 'Frequently Asked Questions', changefreq: 'monthly', priority: 0.7 },
  { path: '/privacy-policy', label: 'Privacy Policy', changefreq: 'yearly', priority: 0.3 },
  { path: '/terms-and-conditions', label: 'Terms & Conditions', changefreq: 'yearly', priority: 0.3 },
  { path: '/cancellation-refund-policy', label: 'Cancellation & Refund Policy', changefreq: 'yearly', priority: 0.3 },
  { path: '/booking-policy', label: 'Booking Policy', changefreq: 'yearly', priority: 0.3 },
];

export const PRIVATE_DISALLOW_PATHS = [
  '/admin',
  '/admin/',
  '/user',
  '/user/',
  '/login',
  '/signup',
  '/verify-email',
  '/forgot-password',
  '/reset-password',
  '/book-puja',
  '/kundli-making/payment/',
  '/kundli-making/success/',
  '/newsletter/unsubscribe',
  '/403',
  '/api/',
];

export const SEO_SCHEMA_TYPES = [
  'WebPage',
  'Service',
  'Article',
  'BlogPosting',
  'FAQPage',
  'CollectionPage',
  'AboutPage',
  'ContactPage',
];

export function escapeXml(value = '') {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function safeJsonLdStringify(data) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function normalizeBaseUrl(rawUrl, fallback = DEFAULT_SITE_URL) {
  const candidate = String(rawUrl || '').trim();
  if (!candidate) return fallback.replace(/\/+$/, '');
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return fallback.replace(/\/+$/, '');
    }
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  } catch {
    return fallback.replace(/\/+$/, '');
  }
}

export function normalizeRoutePath(rawPath = '/') {
  const trimmed = String(rawPath || '/').trim();
  if (!trimmed) return '/';
  const withoutHash = trimmed.split('#')[0] || '/';
  const withoutQuery = withoutHash.split('?')[0] || '/';
  const withLeadingSlash = withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
  const collapsed = withLeadingSlash.replace(/\/{2,}/g, '/');
  if (collapsed.length > 1 && collapsed.endsWith('/')) {
    return collapsed.slice(0, -1);
  }
  return collapsed;
}

export function isPrivateOrExcludedPath(pathname = '') {
  const normalized = normalizeRoutePath(pathname).toLowerCase();
  return PRIVATE_DISALLOW_PATHS.some((prefix) => {
    const clean = prefix.toLowerCase();
    if (clean.endsWith('/')) {
      return normalized === clean.slice(0, -1) || normalized.startsWith(clean);
    }
    return normalized === clean || normalized.startsWith(`${clean}/`);
  });
}

export function normalizeCanonicalUrl(rawUrl, baseUrl = DEFAULT_SITE_URL, fallbackPath = '/') {
  const cleanBase = normalizeBaseUrl(baseUrl);
  const candidate = String(rawUrl || '').trim();
  const safePath = normalizeRoutePath(fallbackPath);

  if (!candidate) {
    return safePath === '/' ? `${cleanBase}/` : `${cleanBase}${safePath}`;
  }

  if (candidate.startsWith('/')) {
    const p = normalizeRoutePath(candidate);
    return p === '/' ? `${cleanBase}/` : `${cleanBase}${p}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return safePath === '/' ? `${cleanBase}/` : `${cleanBase}${safePath}`;
    }
    const cleanPath = normalizeRoutePath(parsed.pathname || '/');
    return cleanPath === '/' ? `${parsed.origin}/` : `${parsed.origin}${cleanPath}`;
  } catch {
    return safePath === '/' ? `${cleanBase}/` : `${cleanBase}${safePath}`;
  }
}

export function isValidSafeSeoUrl(rawUrl, { allowRelative = true } = {}) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return true;
  if (allowRelative && trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function formatRobotsDirective({ noIndex = false, noFollow = false } = {}) {
  const indexPart = noIndex ? 'noindex' : 'index';
  const followPart = noFollow ? 'nofollow' : 'follow';
  return `${indexPart}, ${followPart}`;
}

export function truncateText(text = '', maxLength = 160) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLength) return clean;
  const sliced = clean.slice(0, maxLength - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > 40 ? sliced.slice(0, lastSpace) : sliced).trim()}…`;
}

export function buildFallbackTitle(name = '', siteName = 'Ujjain Puja') {
  const clean = String(name || '').trim();
  if (!clean) return siteName;
  if (clean.toLowerCase().includes(siteName.toLowerCase())) return clean;
  return `${clean} | ${siteName}`;
}

export function buildFallbackDescription(summary = '', fallback = '') {
  const clean = String(summary || '').replace(/\s+/g, ' ').trim();
  if (clean) return truncateText(clean, 160);
  return truncateText(fallback, 160);
}

export function toIsoDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function buildSitemapXml(entries = [], baseUrl = DEFAULT_SITE_URL) {
  const cleanBase = normalizeBaseUrl(baseUrl);
  const seen = new Set();
  const rows = [];

  for (const entry of entries) {
    if (!entry || entry.noIndex) continue;
    const rawLoc = entry.loc || entry.path || '';
    if (!rawLoc) continue;

    // Extract pathname for exclusion checks
    let pathCheck = rawLoc;
    try {
      if (rawLoc.startsWith('http://') || rawLoc.startsWith('https://')) {
        pathCheck = new URL(rawLoc).pathname;
      }
    } catch {
      continue;
    }
    if (isPrivateOrExcludedPath(pathCheck)) continue;

    const canonicalLoc = normalizeCanonicalUrl(rawLoc, cleanBase, pathCheck);
    if (seen.has(canonicalLoc)) continue;
    seen.add(canonicalLoc);

    const lastmod = toIsoDate(entry.lastmod);
    const changefreq = entry.changefreq || '';
    const priority =
      typeof entry.priority === 'number' && entry.priority >= 0 && entry.priority <= 1
        ? entry.priority.toFixed(1)
        : '';

    const parts = [`    <loc>${escapeXml(canonicalLoc)}</loc>`];
    if (lastmod) parts.push(`    <lastmod>${escapeXml(lastmod.slice(0, 10))}</lastmod>`);
    if (changefreq) parts.push(`    <changefreq>${escapeXml(changefreq)}</changefreq>`);
    if (priority) parts.push(`    <priority>${escapeXml(priority)}</priority>`);

    rows.push(`  <url>\n${parts.join('\n')}\n  </url>`);
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...rows,
    '</urlset>',
    '',
  ].join('\n');
}

export function buildRobotsTxt({
  baseUrl = DEFAULT_SITE_URL,
  extraRules = '',
  disallowPaths = PRIVATE_DISALLOW_PATHS,
} = {}) {
  const cleanBase = normalizeBaseUrl(baseUrl);
  const uniqueDisallows = Array.from(new Set(disallowPaths.filter(Boolean)));
  const lines = [
    '# Ujjain Puja — robots.txt',
    'User-agent: *',
    'Allow: /',
    'Allow: /pujas',
    'Allow: /puja-categories',
    'Allow: /kundli-making',
    'Allow: /taxi-booking',
    'Allow: /cab-booking',
    'Allow: /blog',
    'Allow: /testimonials',
    'Allow: /gallery',
    'Allow: /about',
    'Allow: /contact',
    'Allow: /faqs',
    '',
    '# Disallow private, account, admin, checkout, and API routes',
    ...uniqueDisallows.map((p) => `Disallow: ${p}`),
  ];

  // Explicit AI/search-assistant crawler groups: same public allowlist and
  // private disallows as `*` (a specific group replaces the wildcard group,
  // so disallows must be repeated here). Public content stays crawlable by
  // legitimate AI crawlers; nothing extra is exposed.
  const AI_CRAWLERS = ['GPTBot', 'ChatGPT-User', 'ClaudeBot', 'PerplexityBot'];
  for (const ua of AI_CRAWLERS) {
    lines.push('', `User-agent: ${ua}`, 'Allow: /', ...uniqueDisallows.map((p) => `Disallow: ${p}`));
  }

  const cleanExtra = String(extraRules || '').trim();
  if (cleanExtra) {
    lines.push('', '# Additional Rules', cleanExtra);
  }

  lines.push('', `Sitemap: ${cleanBase}/sitemap.xml`, '');
  return lines.join('\n');
}

/**
 * @param {object} [options]
 * @param {string} [options.siteName]
 * @param {string} [options.baseUrl]
 * @param {string} [options.description]
 * @param {Array<Record<string, any>>} [options.pujas]
 * @param {Array<Record<string, any>>} [options.blogs]
 * @param {string} [options.contactEmail]
 * @param {string} [options.contactPhone]
 */
export function buildLlmsTxt({
  siteName = 'Ujjain Puja',
  baseUrl = DEFAULT_SITE_URL,
  description = '',
  pujas = [],
  blogs = [],
  contactEmail = '',
  contactPhone = '',
  serviceAreas = [],
  maxPujas = 24,
  maxBlogs = 15,
  variant = 'standard',
} = {}) {
  const isFull = variant === 'full';
  const cleanBase = normalizeBaseUrl(baseUrl);
  const safeDesc =
    String(description || '').trim() ||
    'Ujjain Puja is a spiritual services and pilgrimage travel platform based in Ujjain, Madhya Pradesh, India, offering traditional Vedic puja booking, Janam Kundli making, local sightseeing taxi requests, and long-distance intercity cab requests.';

  const lines = [
    `# ${siteName}${isFull ? ' — Full Index' : ''}`,
    '',
    `> ${safeDesc}`,
    '',
    '## Core Services',
    `- [Puja Services](${cleanBase}/pujas): Browse traditional Hindu pujas and Vedic rituals in Ujjain (online and offline options where configured).`,
    `- [Puja Categories](${cleanBase}/puja-categories): Organized directory of Dosh Nivaran, Navgraha, Shiva, Pitru, and special anushthan rituals.`,
    `- [Kundli Making](${cleanBase}/kundli-making): Request a personalized Janam Kundli (Vedic birth chart) using your birth date, time, and birthplace.`,
    `- [Local Taxi Booking](${cleanBase}/taxi-booking): Local sightseeing taxi requests for Ujjain Darshan, Nalkheda Darshan, Omkareshwar Darshan, and Indore Visiting. No advance online payment is required for travel bookings.`,
    `- [Long-Distance Cab Booking](${cleanBase}/cab-booking): One-way and return intercity cab requests between Ujjain, Indore, Nalkheda, Omkareshwar, and custom destinations.`,
    '',
    '## Key Public Pages',
    `- [Home](${cleanBase}/): Main overview of services, latest articles, and devotee testimonials.`,
    `- [Blog & Spiritual Guides](${cleanBase}/blog): Educational articles on Vedic rituals, Ujjain temples, Jyotisha, and pilgrimage preparation.`,
    `- [Testimonials](${cleanBase}/testimonials): Approved devotee reviews and reflections.`,
    `- [Sacred Gallery](${cleanBase}/gallery): Temple photography and ritual video showcase.`,
    `- [About Us](${cleanBase}/about): Brand background, mission, and heritage focus in Ujjain.`,
    `- [FAQs](${cleanBase}/faqs): Frequently asked questions about pujas, booking, payments, and travel.`,
    `- [Contact Us](${cleanBase}/contact): Enquiries and pilgrimage coordination.`,
    '',
    '## Policies & Trust',
    `- [Privacy Policy](${cleanBase}/privacy-policy)`,
    `- [Terms and Conditions](${cleanBase}/terms-and-conditions)`,
    `- [Cancellation & Refund Policy](${cleanBase}/cancellation-refund-policy)`,
    `- [Booking Policy](${cleanBase}/booking-policy)`,
  ];

  const activePujas = Array.isArray(pujas) ? pujas.filter((p) => p && p.slug && p.isActive !== false).slice(0, Math.max(0, Number(maxPujas) || 0)) : [];
  if (activePujas.length > 0) {
    lines.push('', '## Featured Ritual Guides');
    for (const p of activePujas) {
      const desc = truncateText(p.shortDescription || '', 120);
      lines.push(`- [${p.name}](${cleanBase}/pujas/${encodeURIComponent(p.slug)})${desc ? `: ${desc}` : ''}`);
    }
  }

  const publishedBlogs = Array.isArray(blogs) ? blogs.filter((b) => b && b.slug && b.status === 'PUBLISHED').slice(0, Math.max(0, Number(maxBlogs) || 0)) : [];
  if (publishedBlogs.length > 0) {
    lines.push('', '## Recent Published Articles');
    for (const b of publishedBlogs) {
      const desc = truncateText(b.excerpt || '', 120);
      lines.push(`- [${b.title}](${cleanBase}/blog/${encodeURIComponent(b.slug)})${desc ? `: ${desc}` : ''}`);
    }
  }

  const cleanAreas = (Array.isArray(serviceAreas) ? serviceAreas : []).map((s) => String(s).trim()).filter(Boolean);
  lines.push('', '## Service Areas & Important Notes');
  lines.push('- Primary Location: Ujjain, Madhya Pradesh, India.');
  lines.push(
    cleanAreas.length > 0
      ? `- Travel Service Coverage: ${cleanAreas.join(', ')} (plus custom intercity cab routes).`
      : '- Travel Service Coverage: Ujjain, Indore, Nalkheda, and Omkareshwar (plus custom intercity cab routes).'
  );
  lines.push('- Spiritual Observance Notice: Traditional Vedic rituals are devotional observances; specific medical, financial, marital, or personal outcomes are never guaranteed.');
  lines.push('- Travel Booking Policy: Taxi and cab requests are submitted online without advance payment and confirmed directly by a coordinator.');

  if (contactEmail || contactPhone) {
    lines.push('', '## Public Contact');
    if (contactPhone) lines.push(`- Phone: ${contactPhone}`);
    if (contactEmail) lines.push(`- Email: ${contactEmail}`);
  }

  lines.push('', `## Discovery Feeds`, `- [XML Sitemap](${cleanBase}/sitemap.xml)`, `- [Blog RSS Feed](${cleanBase}/rss.xml)`, '');
  return lines.join('\n');
}

/**
 * @param {object} [options]
 * @param {string} [options.siteName]
 * @param {string} [options.baseUrl]
 * @param {string} [options.description]
 * @param {Array<Record<string, any>>} [options.blogs]
 */
export function buildBlogRssXml({
  siteName = 'Ujjain Puja',
  baseUrl = DEFAULT_SITE_URL,
  description = 'Spiritual guides, ritual explanations, and pilgrimage articles from Ujjain Puja.',
  blogs = [],
} = {}) {
  const cleanBase = normalizeBaseUrl(baseUrl);
  const published = Array.isArray(blogs)
    ? blogs.filter((b) => b && b.slug && b.status === 'PUBLISHED').slice(0, 30)
    : [];

  const items = published.map((blog) => {
    const link = `${cleanBase}/blog/${encodeURIComponent(blog.slug)}`;
    const pubDate = toIsoDate(blog.publishedAt || blog.createdAt);
    const rfcDate = pubDate ? new Date(pubDate).toUTCString() : new Date().toUTCString();
    const summary = truncateText(blog.excerpt || blog.seo?.metaDescription || '', 300);
    return [
      '    <item>',
      `      <title>${escapeXml(blog.title || '')}</title>`,
      `      <link>${escapeXml(link)}</link>`,
      `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
      `      <pubDate>${escapeXml(rfcDate)}</pubDate>`,
      `      <description>${escapeXml(summary)}</description>`,
      '    </item>',
    ].join('\n');
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0">',
    '  <channel>',
    `    <title>${escapeXml(`${siteName} Blog`)}</title>`,
    `    <link>${escapeXml(`${cleanBase}/blog`)}</link>`,
    `    <description>${escapeXml(description)}</description>`,
    '    <language>en-IN</language>',
    ...items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}

/**
 * Pure internal SEO health audit across real page overrides, pujas, and blogs.
 * Never fabricates external Search Console / Analytics metrics.
 * @param {object} [options]
 * @param {string} [options.baseUrl]
 * @param {Array<Record<string, any>>} [options.pageOverrides]
 * @param {Array<Record<string, any>>} [options.pujas]
 * @param {Array<Record<string, any>>} [options.blogs]
 */
export function runInternalSeoAuditChecks({
  baseUrl = DEFAULT_SITE_URL,
  pageOverrides = [],
  pujas = [],
  blogs = [],
} = {}) {
  const issues = [];
  const titleMap = new Map();
  const descMap = new Map();

  const recordText = (map, value, itemRef) => {
    const norm = String(value || '').trim().toLowerCase();
    if (!norm) return;
    const list = map.get(norm) || [];
    list.push(itemRef);
    map.set(norm, list);
  };

  const inspectRecord = ({ type, id, name, path, title, description, canonical, imageUrl, imageAlt, noIndex, schemaType }) => {
    const ref = { type, id, name, path };
    const cleanTitle = String(title || '').trim();
    const cleanDesc = String(description || '').trim();
    const cleanCanonical = String(canonical || '').trim();

    if (noIndex) return;

    if (!cleanTitle) {
      issues.push({ severity: 'error', code: 'MISSING_TITLE', entityType: type, path, message: `${name}: Missing meta title.` });
    } else {
      if (cleanTitle.length > 70) {
        issues.push({ severity: 'warning', code: 'LONG_TITLE', entityType: type, path, message: `${name}: Meta title is ${cleanTitle.length} chars (recommended 30–65).` });
      }
      recordText(titleMap, cleanTitle, ref);
    }

    if (!cleanDesc) {
      issues.push({ severity: 'error', code: 'MISSING_DESCRIPTION', entityType: type, path, message: `${name}: Missing meta description.` });
    } else {
      if (cleanDesc.length < 70 || cleanDesc.length > 170) {
        issues.push({ severity: 'warning', code: 'DESCRIPTION_LENGTH', entityType: type, path, message: `${name}: Meta description is ${cleanDesc.length} chars (recommended 70–160).` });
      }
      recordText(descMap, cleanDesc, ref);
    }

    if (cleanCanonical && !isValidSafeSeoUrl(cleanCanonical, { allowRelative: true })) {
      issues.push({ severity: 'error', code: 'INVALID_CANONICAL', entityType: type, path, message: `${name}: Invalid canonical URL format.` });
    }

    if (imageUrl && !String(imageAlt || '').trim()) {
      issues.push({ severity: 'warning', code: 'MISSING_ALT_TEXT', entityType: type, path, message: `${name}: Primary image is missing descriptive alt text.` });
    }

    if (!schemaType) {
      issues.push({ severity: 'info', code: 'MISSING_SCHEMA_TYPE', entityType: type, path, message: `${name}: Schema type not explicitly assigned (using safe fallback).` });
    }
  };

  for (const route of STATIC_INDEXABLE_ROUTES) {
    const ov = pageOverrides.find((p) => normalizeRoutePath(p.path) === route.path);
    inspectRecord({
      type: 'PAGE',
      id: route.path,
      name: route.label,
      path: route.path,
      title: ov?.metaTitle || `${route.label} | Ujjain Puja`,
      description: ov?.metaDescription || '',
      canonical: ov?.canonicalUrl || normalizeCanonicalUrl(route.path, baseUrl, route.path),
      imageUrl: ov?.ogImageUrl || '',
      imageAlt: ov?.ogImageUrl ? route.label : '',
      noIndex: Boolean(ov?.noIndex),
      schemaType: ov?.schemaType || 'WebPage',
    });
  }

  for (const puja of pujas) {
    if (!puja || puja.isActive === false) continue;
    const p = `/pujas/${puja.slug}`;
    inspectRecord({
      type: 'PUJA',
      id: String(puja._id || puja.id || puja.slug),
      name: puja.name,
      path: p,
      title: puja.seo?.metaTitle || `${puja.name} in Ujjain – Vidhi, Samagri & Booking`,
      description: puja.seo?.metaDescription || puja.shortDescription || '',
      canonical: puja.seo?.canonicalUrl || normalizeCanonicalUrl(p, baseUrl, p),
      imageUrl: puja.image || '',
      imageAlt: puja.imageAlt || '',
      noIndex: Boolean(puja.seo?.noIndex),
      schemaType: puja.seo?.schemaType || 'Service',
    });
  }

  for (const blog of blogs) {
    if (!blog || blog.status !== 'PUBLISHED') continue;
    const p = `/blog/${blog.slug}`;
    inspectRecord({
      type: 'BLOG',
      id: String(blog._id || blog.id || blog.slug),
      name: blog.title,
      path: p,
      title: blog.seo?.metaTitle || blog.title || '',
      description: blog.seo?.metaDescription || blog.excerpt || '',
      canonical: blog.seo?.canonicalUrl || normalizeCanonicalUrl(p, baseUrl, p),
      imageUrl: blog.featuredImage || '',
      imageAlt: blog.featuredImageAltText || '',
      noIndex: Boolean(blog.seo?.noIndex),
      schemaType: 'BlogPosting',
    });
  }

  for (const [val, refs] of titleMap.entries()) {
    if (refs.length > 1) {
      issues.push({
        severity: 'error',
        code: 'DUPLICATE_TITLE',
        entityType: 'GLOBAL',
        path: refs.map((r) => r.path).join(', '),
        message: `Duplicate meta title "${truncateText(val, 60)}" used on ${refs.length} pages.`,
      });
    }
  }

  for (const [val, refs] of descMap.entries()) {
    if (refs.length > 1) {
      issues.push({
        severity: 'warning',
        code: 'DUPLICATE_DESCRIPTION',
        entityType: 'GLOBAL',
        path: refs.map((r) => r.path).join(', '),
        message: `Duplicate meta description "${truncateText(val, 60)}" used on ${refs.length} pages.`,
      });
    }
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const infoCount = issues.filter((i) => i.severity === 'info').length;

  return {
    checkedAt: new Date().toISOString(),
    summary: {
      staticRoutesCount: STATIC_INDEXABLE_ROUTES.length,
      activePujasCount: pujas.filter((p) => p && p.isActive !== false).length,
      publishedBlogsCount: blogs.filter((b) => b && b.status === 'PUBLISHED').length,
      draftOrUnpublishedBlogsCount: blogs.filter((b) => b && b.status !== 'PUBLISHED').length,
      errorCount,
      warningCount,
      infoCount,
      externalMetricsNote:
        'Search Console impressions, clicks, indexing coverage, and Core Web Vitals require external account verification and are not simulated here.',
    },
    issues,
  };
}
