/**
 * Pure, zero-dependency AEO, GEO, SSRF-guard, and SEO Registry rules.
 * Strictly JavaScript — safe for Node runtime, backend services, and unit tests.
 * Never fabricates FAQs, addresses, ratings, credentials, or search metrics.
 */

const PRIVATE_IPV4_PATTERNS = [
  /^0\./,
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.168\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^198\.(1[89])\./,
  /^22[4-9]\./,
  /^23\d\./,
  /^24\d\./,
  /^25[0-5]\./,
];

const PRIVATE_IPV6_PATTERNS = [
  /^::1$/,
  /^::$/,
  /^::ffff:(0\.|10\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/i,
  /^fc/i,
  /^fd/i,
  /^fe80/i,
];

/**
 * Validates that a URL is safe for server-side outbound requests (SSRF guard).
 * @param {string} rawUrl
 * @param {object} [options]
 * @param {Array<string>} [options.allowedOrigins]
 * @param {boolean} [options.requireHttps]
 * @param {boolean} [options.blockPrivateIps]
 * @returns {{ valid: boolean, normalizedUrl: string, reason: string }}
 */
export function validateSafePublicUrl(
  rawUrl,
  { allowedOrigins = [], requireHttps = false, blockPrivateIps = true } = {}
) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, normalizedUrl: '', reason: 'URL is empty.' };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalizedUrl: '', reason: 'URL syntax is invalid.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, normalizedUrl: '', reason: 'Only http and https URLs are permitted.' };
  }

  if (requireHttps && parsed.protocol !== 'https:') {
    return { valid: false, normalizedUrl: '', reason: 'HTTPS protocol is required.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, normalizedUrl: '', reason: 'Credentials inside URLs are not allowed.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (blockPrivateIps) {
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal'
    ) {
      return { valid: false, normalizedUrl: '', reason: 'Local or internal hostnames are blocked.' };
    }

    if (PRIVATE_IPV4_PATTERNS.some((re) => re.test(host))) {
      return { valid: false, normalizedUrl: '', reason: 'Private or loopback IPv4 addresses are blocked.' };
    }

    if (host.includes(':') && PRIVATE_IPV6_PATTERNS.some((re) => re.test(host))) {
      return { valid: false, normalizedUrl: '', reason: 'Private or loopback IPv6 addresses are blocked.' };
    }
  }

  if (Array.isArray(allowedOrigins) && allowedOrigins.length > 0) {
    const normalizedAllowed = allowedOrigins
      .map((origin) => {
        try {
          return new URL(String(origin).trim()).origin.toLowerCase();
        } catch {
          return '';
        }
      })
      .filter(Boolean);

    if (normalizedAllowed.length > 0 && !normalizedAllowed.includes(parsed.origin.toLowerCase())) {
      return { valid: false, normalizedUrl: '', reason: 'URL origin is not in the permitted host list.' };
    }
  }

  return { valid: true, normalizedUrl: parsed.toString(), reason: '' };
}

/**
 * Classifies a route path into a registry pageType.
 * @param {string} pathname
 * @returns {'STATIC' | 'PUJA' | 'CATEGORY' | 'BLOG' | 'SERVICE' | 'LEGAL'}
 */
export function classifyPageType(pathname = '/') {
  const clean = String(pathname || '/').trim().toLowerCase();
  if (clean.startsWith('/pujas/')) return 'PUJA';
  if (clean.startsWith('/puja-categories/')) return 'CATEGORY';
  if (clean.startsWith('/blog/')) return 'BLOG';
  if (
    clean.includes('privacy-policy') ||
    clean.includes('terms-and-conditions') ||
    clean.includes('cancellation-refund-policy') ||
    clean.includes('booking-policy')
  ) {
    return 'LEGAL';
  }
  if (
    clean.startsWith('/kundli-making') ||
    clean.startsWith('/taxi-booking') ||
    clean.startsWith('/cab-booking') ||
    clean === '/pujas' ||
    clean === '/puja-categories'
  ) {
    return 'SERVICE';
  }
  return 'STATIC';
}

/**
 * Factual Answer Engine Optimization (AEO) readiness analyzer.
 * Strictly evaluates provided content; NEVER fabricates FAQs or answers.
 * @param {object} [input]
 * @param {string} [input.title]
 * @param {string} [input.description]
 * @param {string} [input.content]
 * @param {Array<string>} [input.headings]
 * @param {Array<object>} [input.faqs]
 * @param {boolean} [input.hasCanonical]
 * @param {Array<string>} [input.schemaTypes]
 * @param {boolean} [input.hasInternalLinks]
 * @returns {{ score: number, recommendations: Array<string>, signals: Record<string, boolean | number> }}
 */
export function analyzeAeoReadiness({
  title = '',
  description = '',
  content = '',
  headings = [],
  faqs = [],
  hasCanonical = false,
  schemaTypes = [],
  hasInternalLinks = false,
} = {}) {
  let score = 0;
  const recommendations = [];

  const cleanTitle = String(title || '').trim();
  const cleanDesc = String(description || '').trim();
  const cleanContent = String(content || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const wordCount = cleanContent ? cleanContent.split(' ').length : 0;
  const validFaqs = Array.isArray(faqs)
    ? faqs.filter((f) => f && String(f.question || '').trim() && String(f.answer || '').trim())
    : [];
  const validHeadings = Array.isArray(headings)
    ? headings.map((h) => String(h || '').trim()).filter(Boolean)
    : [];
  const validSchemas = Array.isArray(schemaTypes)
    ? schemaTypes.map((s) => String(s || '').trim()).filter(Boolean)
    : [];

  const hasClearTitle = cleanTitle.length >= 20 && cleanTitle.length <= 70;
  if (hasClearTitle) {
    score += 18;
  } else if (!cleanTitle) {
    recommendations.push('Add a clear, factual page title describing the ritual, article, or service.');
  } else {
    score += 8;
    recommendations.push(`Keep the title concise (20–70 chars; currently ${cleanTitle.length}) for direct answer snippets.`);
  }

  const hasDirectSummary = cleanDesc.length >= 70 && cleanDesc.length <= 165;
  if (hasDirectSummary) {
    score += 22;
  } else if (!cleanDesc) {
    recommendations.push('Add a concise summary (70–160 chars) answering what this page offers.');
  } else {
    score += 10;
    recommendations.push(`Adjust meta description length to 70–160 chars (currently ${cleanDesc.length}).`);
  }

  if (hasCanonical) {
    score += 10;
  } else {
    recommendations.push('Assign a verified canonical URL to avoid duplicate-answer ambiguity.');
  }

  if (validSchemas.length > 0) {
    score += 16;
  } else {
    recommendations.push('Attach accurate structured data (e.g., Service, BlogPosting, or WebPage).');
  }

  if (validFaqs.length > 0) {
    score += 14;
  } else {
    recommendations.push('Add real, verified FAQs only where genuine devotee questions and answers are maintained.');
  }

  if (validHeadings.length >= 2) {
    score += 10;
  } else if (wordCount >= 120) {
    score += 5;
    recommendations.push('Break longer content into descriptive semantic headings for clearer extraction.');
  } else if (wordCount > 0) {
    score += 6;
  } else {
    recommendations.push('Include concise, factual body copy directly grounded in the published service or article.');
  }

  if (hasInternalLinks) {
    score += 10;
  } else {
    recommendations.push('Link contextually to related pujas, guides, or booking pages.');
  }

  return {
    score: Math.min(100, Math.round(score)),
    recommendations,
    signals: {
      hasClearTitle,
      hasDirectSummary,
      hasCanonical: Boolean(hasCanonical),
      schemaCount: validSchemas.length,
      faqCount: validFaqs.length,
      headingCount: validHeadings.length,
      wordCount,
      hasInternalLinks: Boolean(hasInternalLinks),
    },
  };
}

/**
 * Factual Generative Engine / Geographic Optimization (GEO) readiness analyzer.
 * Strictly grounded in real configured service areas and brand details.
 * @param {object} [input]
 * @param {string} [input.title]
 * @param {string} [input.description]
 * @param {string} [input.content]
 * @param {Array<string>} [input.serviceAreas]
 * @param {string} [input.brandName]
 * @param {boolean} [input.hasContact]
 * @param {boolean} [input.hasOrgSchema]
 * @returns {{ score: number, detectedAreas: Array<string>, recommendations: Array<string> }}
 */
export function analyzeGeoReadiness({
  title = '',
  description = '',
  content = '',
  serviceAreas = ['Ujjain', 'Indore', 'Nalkheda', 'Omkareshwar'],
  brandName = 'Ujjain Puja',
  hasContact = false,
  hasOrgSchema = false,
} = {}) {
  let score = 0;
  const recommendations = [];

  const combined = `${title} ${description} ${content}`.replace(/<[^>]+>/g, ' ').toLowerCase();
  const configuredAreas = Array.isArray(serviceAreas)
    ? serviceAreas.map((a) => String(a || '').trim()).filter(Boolean)
    : [];

  const detectedAreas = configuredAreas.filter((area) => combined.includes(area.toLowerCase()));

  if (detectedAreas.length > 0) {
    score += 30;
  } else {
    recommendations.push(
      `Mention applicable verified service locations (${configuredAreas.slice(0, 4).join(', ') || 'Ujjain'}) where factually relevant.`
    );
  }

  const cleanBrand = String(brandName || '').trim().toLowerCase();
  if (cleanBrand && combined.includes(cleanBrand)) {
    score += 20;
  } else {
    recommendations.push(`Include the consistent brand name ("${brandName || 'Ujjain Puja'}") for clear entity association.`);
  }

  if (hasOrgSchema) {
    score += 25;
  } else {
    recommendations.push('Ensure Organization / LocalBusiness schema is configured with verified brand details.');
  }

  if (hasContact) {
    score += 15;
  } else {
    recommendations.push('Configure verified public contact phone or email in SEO Settings (never fabricate contact info).');
  }

  if (String(description || '').trim().length >= 70) {
    score += 10;
  } else {
    recommendations.push('Provide a factual entity summary so generative engines cite the page accurately.');
  }

  return {
    score: Math.min(100, Math.round(score)),
    detectedAreas,
    recommendations,
  };
}

/**
 * Computes internal SEO status separately from external search-engine indexing status.
 * @param {object} [input]
 * @param {string} [input.metaTitle]
 * @param {string} [input.metaDescription]
 * @param {string} [input.canonicalUrl]
 * @param {string} [input.imageUrl]
 * @param {string} [input.imageAlt]
 * @param {boolean} [input.noIndex]
 * @param {string} [input.contentStatus]
 * @returns {{ seoStatus: 'OPTIMAL' | 'NEEDS_ATTENTION' | 'MISSING_SEO' | 'EXCLUDED', issues: Array<string> }}
 */
export function inferInternalSeoStatus({
  metaTitle = '',
  metaDescription = '',
  canonicalUrl = '',
  imageUrl = '',
  imageAlt = '',
  noIndex = false,
  contentStatus = 'PUBLISHED',
} = {}) {
  if (noIndex || contentStatus !== 'PUBLISHED') {
    return { seoStatus: 'EXCLUDED', issues: [] };
  }

  const issues = [];
  const t = String(metaTitle || '').trim();
  const d = String(metaDescription || '').trim();
  const c = String(canonicalUrl || '').trim();

  if (!t) issues.push('Missing meta title');
  else if (t.length > 70) issues.push(`Title length ${t.length} chars (>70)`);

  if (!d) issues.push('Missing meta description');
  else if (d.length < 70 || d.length > 170) issues.push(`Description length ${d.length} chars (target 70–160)`);

  if (!c) issues.push('Missing canonical URL');
  if (imageUrl && !String(imageAlt || '').trim()) issues.push('Missing image alt text');

  if (!t || !d) return { seoStatus: 'MISSING_SEO', issues };
  if (issues.length > 0) return { seoStatus: 'NEEDS_ATTENTION', issues };
  return { seoStatus: 'OPTIMAL', issues: [] };
}

/**
 * Exponential backoff delay for failed background indexing jobs (30s -> 60s -> 2m -> ... capped at 30m).
 * @param {number} attempts
 * @returns {number}
 */
export function calculateNextRetryDelayMs(attempts = 1) {
  const safeAttempts = Math.max(1, Number(attempts) || 1);
  return Math.min(30 * 60 * 1000, 30 * 1000 * Math.pow(2, safeAttempts - 1));
}

/**
 * Maps internal audit issue codes to standardized severities.
 * @param {string} code
 * @returns {'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW'}
 */
export function computeAuditSeverity(code = '') {
  switch (String(code || '').toUpperCase()) {
    case 'MISSING_TITLE':
    case 'INVALID_CANONICAL':
    case 'UNPUBLISHED_IN_SITEMAP':
    case 'BROKEN_IMAGE_URL':
      return 'CRITICAL';
    case 'MISSING_DESCRIPTION':
    case 'DUPLICATE_TITLE':
    case 'MISSING_CANONICAL':
    case 'NOINDEX_ON_KEY_PAGE':
      return 'HIGH';
    case 'DUPLICATE_DESCRIPTION':
    case 'LONG_TITLE':
    case 'DESCRIPTION_LENGTH':
    case 'MISSING_ALT_TEXT':
    case 'THIN_METADATA':
      return 'MEDIUM';
    default:
      return 'LOW';
  }
}
