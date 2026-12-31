const ALLOWED_TAGS = new Set([
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'br', 'hr',
  'strong', 'b', 'em', 'i', 'u', 's', 'mark', 'small', 'sub', 'sup', 'code', 'pre',
  'ul', 'ol', 'li',
  'blockquote',
  'a',
  'img',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption',
  'div', 'span', 'figure', 'figcaption',
]);

const VOID_TAGS = new Set(['br', 'hr', 'img']);

const DANGEROUS_CONTAINER_REGEX =
  /<\s*(script|style|iframe|object|embed|svg|math|form|input|button|textarea|select|option|meta|link|base|noscript|template)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;

const DANGEROUS_SINGLE_REGEX =
  /<\s*\/?\s*(script|style|iframe|object|embed|svg|math|form|input|button|textarea|select|option|meta|link|base|noscript|template)\b[^>]*\/?\s*>/gi;

const ALLOWED_ATTRS = {
  a: new Set(['href', 'title', 'target', 'rel']),
  img: new Set(['src', 'alt', 'title', 'width', 'height', 'loading']),
  th: new Set(['colspan', 'rowspan', 'scope']),
  td: new Set(['colspan', 'rowspan']),
  ol: new Set(['start']),
  table: new Set(['border']),
};

export function isSafeUrl(raw, { allowRelative = true, allowMailto = false } = {}) {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  // Reject control characters and whitespace tricks (e.g. "java\tscript:")
  const compact = trimmed.replace(/[\u0000-\u0020]+/g, '');
  if (/^(javascript|vbscript|data|file|blob):/i.test(compact)) {
    return false;
  }
  if (allowRelative && (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return true;
  }
  if (allowMailto && /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function decodeBasicEntities(value = '') {
  return String(value)
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function parseSafeAttributes(tagName, rawAttrString = '') {
  const allowed = ALLOWED_ATTRS[tagName];
  if (!allowed || !rawAttrString.trim()) {
    return tagName === 'img' ? ' loading="lazy"' : '';
  }

  const out = [];
  let hasTargetBlank = false;
  let hasLoading = false;

  const attrRegex = /([a-zA-Z0-9:-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = attrRegex.exec(rawAttrString)) !== null) {
    const name = match[1].toLowerCase();
    // Never allow inline event handlers or inline style
    if (name.startsWith('on') || name === 'style' || name === 'srcdoc') continue;
    if (!allowed.has(name)) continue;

    const rawVal = match[2] ?? match[3] ?? match[4] ?? '';
    const decoded = decodeBasicEntities(rawVal).trim();

    if (name === 'href') {
      if (!isSafeUrl(decoded, { allowRelative: true, allowMailto: true })) continue;
      out.push(`href="${escapeHtml(decoded)}"`);
      continue;
    }

    if (name === 'src') {
      if (!isSafeUrl(decoded, { allowRelative: true, allowMailto: false })) continue;
      out.push(`src="${escapeHtml(decoded)}"`);
      continue;
    }

    if (name === 'target') {
      if (decoded === '_blank') {
        hasTargetBlank = true;
        out.push('target="_blank"');
      }
      continue;
    }

    if (name === 'rel') {
      // Overwritten safely below if target="_blank"
      continue;
    }

    if (name === 'loading') {
      if (decoded === 'lazy' || decoded === 'eager') {
        hasLoading = true;
        out.push(`loading="${decoded}"`);
      }
      continue;
    }

    if (name === 'colspan' || name === 'rowspan' || name === 'start' || name === 'width' || name === 'height') {
      const n = Number(decoded);
      if (Number.isInteger(n) && n >= 0 && n <= 4000) {
        out.push(`${name}="${n}"`);
      }
      continue;
    }

    if (name === 'scope') {
      if (['col', 'row', 'colgroup', 'rowgroup'].includes(decoded.toLowerCase())) {
        out.push(`scope="${decoded.toLowerCase()}"`);
      }
      continue;
    }

    out.push(`${name}="${escapeHtml(decoded)}"`);
  }

  if (tagName === 'a' && hasTargetBlank) {
    out.push('rel="noopener noreferrer"');
  }
  if (tagName === 'img' && !hasLoading) {
    out.push('loading="lazy"');
  }

  return out.length > 0 ? ` ${out.join(' ')}` : '';
}

export function sanitizeRichHtml(rawHtml = '') {
  if (typeof rawHtml !== 'string') return '';
  let html = rawHtml
    // Strip HTML comments (including IE conditional comments)
    .replace(/<!--[\s\S]*?-->/g, '')
    // Strip dangerous container elements including their bodies
    .replace(DANGEROUS_CONTAINER_REGEX, '')
    .replace(DANGEROUS_SINGLE_REGEX, '');

  // Rebuild every remaining tag through strict allowlist
  html = html.replace(/<\s*(\/?)\s*([a-zA-Z0-9]+)\b([^>]*)>/g, (_full, slash, rawTag, attrs) => {
    const tag = String(rawTag).toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (slash) {
      return VOID_TAGS.has(tag) ? '' : `</${tag}>`;
    }
    const safeAttrs = parseSafeAttributes(tag, attrs);
    return VOID_TAGS.has(tag) ? `<${tag}${safeAttrs} />` : `<${tag}${safeAttrs}>`;
  });

  // Remove stray unclosed angle brackets that look like script attempts
  return html.trim();
}

export function normalizeCommaList(input) {
  const rawItems = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(',')
      : [];

  const seen = new Set();
  const result = [];
  for (const item of rawItems) {
    const clean = String(item ?? '').trim().replace(/\s+/g, ' ');
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

export function stripHtmlToText(html = '') {
  return String(html)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizePlainText(input = '', maxLength = 2000) {
  const clean = String(input ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/\r\n/g, '\n')
    .trim();
  return maxLength > 0 ? clean.slice(0, maxLength) : clean;
}
