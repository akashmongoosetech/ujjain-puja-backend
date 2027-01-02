import crypto from 'crypto';
import { env } from '../config/env.js';
import { validateSafePublicUrl } from './aeoGeoRules.js';

const REQUEST_TIMEOUT_MS = 12000;

function truncateResponse(value = '', maxLen = 1500) {
  const str = typeof value === 'string' ? value : JSON.stringify(value || '');
  return str.length > maxLen ? `${str.slice(0, maxLen)}…` : str;
}

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function parseGscServiceAccount() {
  if (env.gscServiceAccountJson) {
    try {
      const parsed = JSON.parse(env.gscServiceAccountJson);
      if (parsed.client_email && parsed.private_key) {
        return {
          clientEmail: parsed.client_email,
          privateKey: String(parsed.private_key).replace(/\\n/g, '\n'),
        };
      }
    } catch {
      return null;
    }
  }
  if (env.gscClientEmail && env.gscPrivateKey) {
    return {
      clientEmail: env.gscClientEmail,
      privateKey: String(env.gscPrivateKey).replace(/\\n/g, '\n'),
    };
  }
  return null;
}

async function resolveGscAccessToken() {
  if (env.gscAccessToken) {
    return { token: env.gscAccessToken, source: 'env_access_token' };
  }

  const sa = parseGscServiceAccount();
  if (!sa) return { token: '', source: 'none' };

  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: sa.clientEmail,
      scope: 'https://www.googleapis.com/auth/webmasters',
      aud: 'https://oauth2.googleapis.com/token',
      exp: now + 3600,
      iat: now,
    })
  );

  const unsignedJwt = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsignedJwt);
  const signature = signer
    .sign(sa.privateKey, 'base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');

  const assertion = `${unsignedJwt}.${signature}`;
  const res = await fetchWithTimeout('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google OAuth token exchange failed (HTTP ${res.status}): ${truncateResponse(errText, 240)}`);
  }

  const data = await res.json();
  return { token: data.access_token || '', source: 'service_account' };
}

/**
 * Honest connection status report for search engine providers.
 * Never exposes API keys, tokens, or private keys.
 * @param {Record<string, any> | null} settings
 */
export function getProvidersStatus(settings = null) {
  const gscPropertyUrl = String(settings?.gscPropertyUrl || env.gscPropertyUrl || '').trim();
  const hasGscAuth = Boolean(env.gscAccessToken || parseGscServiceAccount());
  const gscStatus = hasGscAuth && gscPropertyUrl
    ? 'CONNECTED'
    : hasGscAuth || gscPropertyUrl
      ? 'PARTIALLY_CONFIGURED'
      : 'NOT_CONNECTED';

  const bingSiteUrl = String(settings?.bingSiteUrl || env.bingSiteUrl || '').trim();
  const hasBingKey = Boolean(env.bingWebmasterApiKey);
  const bingStatus = hasBingKey && bingSiteUrl
    ? 'CONNECTED'
    : hasBingKey || bingSiteUrl
      ? 'PARTIALLY_CONFIGURED'
      : 'NOT_CONNECTED';

  const indexNowConfigured = Boolean(env.indexNowKey && env.indexNowHost);

  return [
    {
      provider: 'GOOGLE_SEARCH_CONSOLE',
      name: 'Google Search Console API',
      status: gscStatus,
      configuredProperty: gscPropertyUrl,
      credentialsConfigured: hasGscAuth,
      supportedOperations: ['SUBMIT_SITEMAP', 'INSPECT_URL'],
      unsupportedOperations: ['FORCE_URL_INDEXING'],
      note:
        gscStatus === 'CONNECTED'
          ? 'Configured for sitemap submission and URL Inspection API. Google does not offer a general Indexing API for ordinary service/blog pages.'
          : gscStatus === 'PARTIALLY_CONFIGURED'
            ? 'Set both GSC_PROPERTY_URL and server-side credentials (GSC_SERVICE_ACCOUNT_JSON or GSC_CLIENT_EMAIL + GSC_PRIVATE_KEY or GOOGLE_SEARCH_CONSOLE_ACCESS_TOKEN).'
            : 'Not configured. Add server-side Google Search Console credentials in backend environment variables to enable live sitemap submission and URL inspection.',
    },
    {
      provider: 'BING_WEBMASTER',
      name: 'Bing Webmaster Tools API',
      status: bingStatus,
      configuredProperty: bingSiteUrl,
      credentialsConfigured: hasBingKey,
      supportedOperations: ['SUBMIT_SITEMAP', 'SUBMIT_URL'],
      unsupportedOperations: [],
      note:
        bingStatus === 'CONNECTED'
          ? 'Configured for real-time sitemap submission and individual URL submission via the official Bing Webmaster API.'
          : bingStatus === 'PARTIALLY_CONFIGURED'
            ? 'Set both BING_SITE_URL and BING_WEBMASTER_API_KEY in backend environment variables.'
            : 'Not configured. Add BING_WEBMASTER_API_KEY and BING_SITE_URL in backend environment variables to enable live URL & sitemap submissions.',
    },
    {
      provider: 'INDEXNOW',
      name: 'IndexNow Protocol',
      status: indexNowConfigured ? 'CONNECTED' : 'NOT_CONNECTED',
      configuredProperty: env.indexNowHost || '',
      credentialsConfigured: indexNowConfigured,
      supportedOperations: ['SUBMIT_URLS'],
      unsupportedOperations: [],
      note:
        indexNowConfigured
          ? 'Configured for instant indexing on Bing, Yandex, Seznam, Yep, Naver, and other participating engines. Supports bulk URL submission.'
          : 'Set INDEXNOW_KEY (from indexnow.org) and INDEXNOW_HOST in backend environment variables to enable instant indexing via IndexNow protocol.',
    },
    {
      provider: 'GOOGLE_INDEXING_API',
      name: 'Google Indexing API (Direct Push)',
      status: 'UNSUPPORTED',
      configuredProperty: '',
      credentialsConfigured: false,
      supportedOperations: [],
      unsupportedOperations: ['SUBMIT_URL', 'REINDEX_URL'],
      note:
        'Intentionally disabled per Google policy: Google Indexing API is restricted to JobPosting and BroadcastEvent livestream pages and must not be misused for puja, travel, or blog pages.',
    },
  ];
}

export function requestGscDirectIndexing() {
  return {
    ok: false,
    provider: 'GOOGLE_SEARCH_CONSOLE',
    operation: 'FORCE_URL_INDEXING',
    internalStatus: 'UNSUPPORTED',
    externalStatus: 'UNSUPPORTED',
    httpStatus: null,
    response: '',
    error:
      'Google Indexing API does not support ordinary puja, service, or blog pages. Use Sitemap Submission or GSC URL Inspection instead.',
  };
}

export async function submitSitemapToGsc({ settings, sitemapUrl }) {
  const gscPropertyUrl = String(settings?.gscPropertyUrl || env.gscPropertyUrl || '').trim();
  const safeSitemap = validateSafePublicUrl(sitemapUrl, { blockPrivateIps: true });
  if (!safeSitemap.valid) {
    return {
      ok: false,
      provider: 'GOOGLE_SEARCH_CONSOLE',
      operation: 'SUBMIT_SITEMAP',
      internalStatus: 'FAILED',
      externalStatus: 'ERROR',
      httpStatus: null,
      response: '',
      error: `Invalid sitemap URL: ${safeSitemap.reason}`,
    };
  }

  const hasAuth = Boolean(env.gscAccessToken || parseGscServiceAccount());
  if (!hasAuth || !gscPropertyUrl) {
    return {
      ok: false,
      provider: 'GOOGLE_SEARCH_CONSOLE',
      operation: 'SUBMIT_SITEMAP',
      internalStatus: 'SKIPPED',
      externalStatus: 'NOT_CONNECTED',
      httpStatus: null,
      response: '',
      error: 'Google Search Console API credentials or GSC property URL are not configured.',
    };
  }

  try {
    const { token } = await resolveGscAccessToken();
    const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(gscPropertyUrl)}/sitemaps/${encodeURIComponent(safeSitemap.normalizedUrl)}`;
    const res = await fetchWithTimeout(endpoint, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}` },
    });
    const text = await res.text().catch(() => '');
    if (!res.ok) {
      return {
        ok: false,
        provider: 'GOOGLE_SEARCH_CONSOLE',
        operation: 'SUBMIT_SITEMAP',
        internalStatus: 'FAILED',
        externalStatus: res.status === 403 ? 'REJECTED' : 'ERROR',
        httpStatus: res.status,
        response: truncateResponse(text),
        error: `GSC sitemap submission failed with HTTP ${res.status}.`,
      };
    }

    return {
      ok: true,
      provider: 'GOOGLE_SEARCH_CONSOLE',
      operation: 'SUBMIT_SITEMAP',
      internalStatus: 'SUCCESS',
      externalStatus: 'SUBMITTED',
      httpStatus: res.status,
      response: truncateResponse(text || 'Sitemap submitted to Google Search Console.'),
      error: '',
    };
  } catch (err) {
    return {
      ok: false,
      provider: 'GOOGLE_SEARCH_CONSOLE',
      operation: 'SUBMIT_SITEMAP',
      internalStatus: 'FAILED',
      externalStatus: 'ERROR',
      httpStatus: null,
      response: '',
      error: err.message || 'Failed contacting Google Search Console API.',
    };
  }
}

export async function inspectUrlInGsc({ settings, url }) {
  const gscPropertyUrl = String(settings?.gscPropertyUrl || env.gscPropertyUrl || '').trim();
  const safeUrl = validateSafePublicUrl(url, { blockPrivateIps: true });
  if (!safeUrl.valid) {
    return {
      ok: false,
      provider: 'GOOGLE_SEARCH_CONSOLE',
      operation: 'INSPECT_URL',
      internalStatus: 'FAILED',
      externalStatus: 'ERROR',
      httpStatus: null,
      response: '',
      error: `Invalid URL for inspection: ${safeUrl.reason}`,
      verifiedIndexed: false,
    };
  }

  const hasAuth = Boolean(env.gscAccessToken || parseGscServiceAccount());
  if (!hasAuth || !gscPropertyUrl) {
    return {
      ok: false,
      provider: 'GOOGLE_SEARCH_CONSOLE',
      operation: 'INSPECT_URL',
      internalStatus: 'SKIPPED',
      externalStatus: 'NOT_CONNECTED',
      httpStatus: null,
      response: '',
      error: 'Google Search Console API credentials or GSC property URL are not configured.',
      verifiedIndexed: false,
    };
  }

  try {
    const { token } = await resolveGscAccessToken();
    const res = await fetchWithTimeout('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        inspectionUrl: safeUrl.normalizedUrl,
        siteUrl: gscPropertyUrl,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        provider: 'GOOGLE_SEARCH_CONSOLE',
        operation: 'INSPECT_URL',
        internalStatus: 'FAILED',
        externalStatus: res.status === 403 ? 'REJECTED' : 'ERROR',
        httpStatus: res.status,
        response: truncateResponse(data),
        error: `GSC URL Inspection failed with HTTP ${res.status}.`,
        verifiedIndexed: false,
      };
    }

    const indexResult = data?.inspectionResult?.indexStatusResult || {};
    const verdict = String(indexResult.verdict || '').toUpperCase();
    const coverageState = String(indexResult.coverageState || '');
    const verifiedIndexed = verdict === 'PASS';

    return {
      ok: true,
      provider: 'GOOGLE_SEARCH_CONSOLE',
      operation: 'INSPECT_URL',
      internalStatus: 'SUCCESS',
      externalStatus: verifiedIndexed ? 'VERIFIED_INDEXED' : 'NOT_INDEXED',
      httpStatus: res.status,
      response: truncateResponse({ verdict, coverageState, indexingState: indexResult.indexingState || '' }),
      error: '',
      verifiedIndexed,
    };
  } catch (err) {
    return {
      ok: false,
      provider: 'GOOGLE_SEARCH_CONSOLE',
      operation: 'INSPECT_URL',
      internalStatus: 'FAILED',
      externalStatus: 'ERROR',
      httpStatus: null,
      response: '',
      error: err.message || 'Failed contacting Google Search Console URL Inspection API.',
      verifiedIndexed: false,
    };
  }
}

export async function submitSitemapToBing({ settings, sitemapUrl }) {
  const bingSiteUrl = String(settings?.bingSiteUrl || env.bingSiteUrl || '').trim();
  const safeSitemap = validateSafePublicUrl(sitemapUrl, { blockPrivateIps: true });
  if (!safeSitemap.valid) {
    return {
      ok: false,
      provider: 'BING_WEBMASTER',
      operation: 'SUBMIT_SITEMAP',
      internalStatus: 'FAILED',
      externalStatus: 'ERROR',
      httpStatus: null,
      response: '',
      error: `Invalid sitemap URL: ${safeSitemap.reason}`,
    };
  }

  if (!env.bingWebmasterApiKey || !bingSiteUrl) {
    return {
      ok: false,
      provider: 'BING_WEBMASTER',
      operation: 'SUBMIT_SITEMAP',
      internalStatus: 'SKIPPED',
      externalStatus: 'NOT_CONNECTED',
      httpStatus: null,
      response: '',
      error: 'Bing Webmaster API key or BING_SITE_URL is not configured.',
    };
  }

  try {
    const endpoint = `https://ssl.bing.com/webmaster/api.svc/json/SubmitFeed?apikey=${encodeURIComponent(env.bingWebmasterApiKey)}`;
    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        siteUrl: bingSiteUrl,
        feedUrl: safeSitemap.normalizedUrl,
      }),
    });
    const text = await res.text().catch(() => '');
    if (!res.ok) {
      return {
        ok: false,
        provider: 'BING_WEBMASTER',
        operation: 'SUBMIT_SITEMAP',
        internalStatus: 'FAILED',
        externalStatus: res.status === 403 ? 'REJECTED' : 'ERROR',
        httpStatus: res.status,
        response: truncateResponse(text),
        error: `Bing sitemap submission failed with HTTP ${res.status}.`,
      };
    }

    return {
      ok: true,
      provider: 'BING_WEBMASTER',
      operation: 'SUBMIT_SITEMAP',
      internalStatus: 'SUCCESS',
      externalStatus: 'SUBMITTED',
      httpStatus: res.status,
      response: truncateResponse(text || 'Sitemap submitted to Bing Webmaster Tools.'),
      error: '',
    };
  } catch (err) {
    return {
      ok: false,
      provider: 'BING_WEBMASTER',
      operation: 'SUBMIT_SITEMAP',
      internalStatus: 'FAILED',
      externalStatus: 'ERROR',
      httpStatus: null,
      response: '',
      error: err.message || 'Failed contacting Bing Webmaster Tools API.',
    };
  }
}

export async function submitUrlToBing({ settings, url }) {
  const bingSiteUrl = String(settings?.bingSiteUrl || env.bingSiteUrl || '').trim();
  const safeUrl = validateSafePublicUrl(url, { blockPrivateIps: true });
  if (!safeUrl.valid) {
    return {
      ok: false,
      provider: 'BING_WEBMASTER',
      operation: 'SUBMIT_URL',
      internalStatus: 'FAILED',
      externalStatus: 'ERROR',
      httpStatus: null,
      response: '',
      error: `Invalid URL for Bing submission: ${safeUrl.reason}`,
    };
  }

  if (!env.bingWebmasterApiKey || !bingSiteUrl) {
    return {
      ok: false,
      provider: 'BING_WEBMASTER',
      operation: 'SUBMIT_URL',
      internalStatus: 'SKIPPED',
      externalStatus: 'NOT_CONNECTED',
      httpStatus: null,
      response: '',
      error: 'Bing Webmaster API key or BING_SITE_URL is not configured.',
    };
  }

  try {
    const endpoint = `https://ssl.bing.com/webmaster/api.svc/json/SubmitUrl?apikey=${encodeURIComponent(env.bingWebmasterApiKey)}`;
    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        siteUrl: bingSiteUrl,
        url: safeUrl.normalizedUrl,
      }),
    });
    const text = await res.text().catch(() => '');
    if (!res.ok) {
      return {
        ok: false,
        provider: 'BING_WEBMASTER',
        operation: 'SUBMIT_URL',
        internalStatus: 'FAILED',
        externalStatus: res.status === 403 ? 'REJECTED' : 'ERROR',
        httpStatus: res.status,
        response: truncateResponse(text),
        error: `Bing URL submission failed with HTTP ${res.status}.`,
      };
    }

    return {
      ok: true,
      provider: 'BING_WEBMASTER',
      operation: 'SUBMIT_URL',
      internalStatus: 'SUCCESS',
      externalStatus: 'SUBMITTED',
      httpStatus: res.status,
      response: truncateResponse(text || 'URL submitted to Bing Webmaster Tools.'),
      error: '',
    };
  } catch (err) {
    return {
      ok: false,
      provider: 'BING_WEBMASTER',
      operation: 'SUBMIT_URL',
      internalStatus: 'FAILED',
      externalStatus: 'ERROR',
      httpStatus: null,
      response: '',
      error: err.message || 'Failed contacting Bing Webmaster Tools API.',
    };
  }
}

/**
 * Submit URLs via IndexNow protocol for instant indexing on participating search engines
 * (Bing, Yandex, Seznam, Yep, Naver, etc.)
 *
 * @param {Object} params
 * @param {string[]} params.urls - Array of URLs to submit
 * @param {string} [params.key] - IndexNow API key (optional, uses env.INDEXNOW_KEY if not provided)
 * @param {string} [params.host] - Host/domain (optional, uses env.INDEXNOW_HOST if not provided)
 * @returns {Object} Result with ok status and details
 */
export async function submitUrlsToIndexNow({ urls, key, host }) {
  const indexNowKey = key || env.indexNowKey;
  const indexNowHost = host || env.indexNowHost;

  if (!indexNowKey || !indexNowHost) {
    return {
      ok: false,
      provider: 'INDEXNOW',
      operation: 'SUBMIT_URLS',
      internalStatus: 'SKIPPED',
      externalStatus: 'NOT_CONFIGURED',
      httpStatus: null,
      response: '',
      error: 'IndexNow key or host not configured. Set INDEXNOW_KEY and INDEXNOW_HOST in environment variables.',
    };
  }

  if (!Array.isArray(urls) || urls.length === 0) {
    return {
      ok: false,
      provider: 'INDEXNOW',
      operation: 'SUBMIT_URLS',
      internalStatus: 'FAILED',
      externalStatus: 'ERROR',
      httpStatus: null,
      response: '',
      error: 'No URLs provided for IndexNow submission.',
    };
  }

  // Validate all URLs
  const validUrls = [];
  for (const url of urls) {
    const safeUrl = validateSafePublicUrl(url, { blockPrivateIps: true });
    if (safeUrl.valid) {
      validUrls.push(safeUrl.normalizedUrl);
    }
  }

  if (validUrls.length === 0) {
    return {
      ok: false,
      provider: 'INDEXNOW',
      operation: 'SUBMIT_URLS',
      internalStatus: 'FAILED',
      externalStatus: 'ERROR',
      httpStatus: null,
      response: '',
      error: 'No valid URLs provided for IndexNow submission.',
    };
  }

  try {
    const endpoint = `https://${indexNowHost}/indexnow`;
    const body = {
      host: indexNowHost,
      key: indexNowKey,
      keyLocation: `https://${indexNowHost}/${indexNowKey}.txt`,
      urlList: validUrls,
    };

    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'User-Agent': 'UjjainPuja-IndexNow/1.0',
      },
      body: JSON.stringify(body),
    });

    const text = await res.text().catch(() => '');

    if (!res.ok) {
      return {
        ok: false,
        provider: 'INDEXNOW',
        operation: 'SUBMIT_URLS',
        internalStatus: 'FAILED',
        externalStatus: res.status === 400 ? 'REJECTED' : 'ERROR',
        httpStatus: res.status,
        response: truncateResponse(text),
        error: `IndexNow submission failed with HTTP ${res.status}.`,
      };
    }

    return {
      ok: true,
      provider: 'INDEXNOW',
      operation: 'SUBMIT_URLS',
      internalStatus: 'SUCCESS',
      externalStatus: 'SUBMITTED',
      httpStatus: res.status,
      response: truncateResponse(text || `Submitted ${validUrls.length} URL(s) to IndexNow.`),
      error: '',
      submittedCount: validUrls.length,
    };
  } catch (err) {
    return {
      ok: false,
      provider: 'INDEXNOW',
      operation: 'SUBMIT_URLS',
      internalStatus: 'FAILED',
      externalStatus: 'ERROR',
      httpStatus: null,
      response: '',
      error: err.message || 'Failed contacting IndexNow endpoint.',
    };
  }
}

/**
 * Get IndexNow configuration status
 */
export function getIndexNowStatus() {
  return {
    configured: Boolean(env.indexNowKey && env.indexNowHost),
    host: env.indexNowHost || '',
    keyConfigured: Boolean(env.indexNowKey),
    supportedOperations: ['SUBMIT_URLS'],
    note: env.indexNowKey && env.indexNowHost
      ? 'IndexNow is configured for instant indexing on Bing, Yandex, Seznam, Yep, and other participating engines.'
      : 'Set INDEXNOW_KEY (from indexnow.org) and INDEXNOW_HOST in backend environment variables to enable IndexNow submissions.',
  };
}
