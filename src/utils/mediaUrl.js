const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^0\.0\.0\.0$/,
  /^::1$/,
  /^\[?::1\]?$/,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /\.local$/i,
  /\.internal$/i,
];

function isPrivateOrLocalHostname(hostname = '') {
  const host = String(hostname).trim().toLowerCase();
  if (!host) return true;
  return PRIVATE_HOST_PATTERNS.some((rx) => rx.test(host));
}

export function validateExternalHttpUrl(rawUrl = '') {
  if (typeof rawUrl !== 'string') {
    return { valid: false, reason: 'URL must be a string.' };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: 'URL is required.' };
  }

  // Reject control characters and obfuscated schemes (e.g. "java\tscript:")
  const compact = trimmed.replace(/[\u0000-\u0020]+/g, '');
  if (/^(javascript|vbscript|data|file|blob|ftp):/i.test(compact)) {
    return { valid: false, reason: 'Only http:// and https:// URLs are allowed.' };
  }
  if (trimmed.startsWith('//')) {
    return { valid: false, reason: 'Protocol-relative URLs are not allowed. Use https:// or http://.' };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Please enter a valid complete URL starting with https:// or http://.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, reason: 'Only http:// and https:// URLs are permitted.' };
  }

  if (isPrivateOrLocalHostname(parsed.hostname)) {
    return { valid: false, reason: 'Local, private, or internal network URLs are not allowed.' };
  }

  return { valid: true, url: parsed.toString(), parsed };
}

export function parseVideoUrl(rawUrl = '') {
  const check = validateExternalHttpUrl(rawUrl);
  if (!check.valid) {
    return { supported: false, provider: null, embedUrl: '', autoThumbnailUrl: '', reason: check.reason };
  }

  const { parsed, url } = check;
  const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
  const pathname = parsed.pathname;

  // YouTube formats: watch?v=, youtu.be/, shorts/, embed/, live/
  if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'youtube-nocookie.com' ||
    host === 'youtu.be'
  ) {
    let videoId = '';
    if (host === 'youtu.be') {
      videoId = pathname.split('/').filter(Boolean)[0] || '';
    } else if (pathname.startsWith('/watch')) {
      videoId = parsed.searchParams.get('v') || '';
    } else {
      const m = pathname.match(/^\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]{11})/);
      if (m) videoId = m[1];
    }

    if (/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      return {
        supported: true,
        provider: 'YOUTUBE',
        videoId,
        normalizedUrl: url,
        embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1`,
        autoThumbnailUrl: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
      };
    }

    return {
      supported: false,
      provider: 'YOUTUBE',
      embedUrl: '',
      autoThumbnailUrl: '',
      reason: 'Could not extract a valid 11-character YouTube video ID from this URL.',
    };
  }

  // Vimeo formats: vimeo.com/12345678, player.vimeo.com/video/12345678
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const m = pathname.match(/\/(?:video\/)?(\d{6,12})(?:\/|$)/);
    if (m) {
      const videoId = m[1];
      return {
        supported: true,
        provider: 'VIMEO',
        videoId,
        normalizedUrl: url,
        embedUrl: `https://player.vimeo.com/video/${videoId}`,
        autoThumbnailUrl: '',
      };
    }
    return {
      supported: false,
      provider: 'VIMEO',
      embedUrl: '',
      autoThumbnailUrl: '',
      reason: 'Could not extract a valid Vimeo video ID from this URL.',
    };
  }

  // Direct HTML5 video files (MP4 / WebM / OGG)
  if (/\.(mp4|webm|ogg)(\?.*)?$/i.test(pathname + parsed.search)) {
    return {
      supported: true,
      provider: 'DIRECT',
      normalizedUrl: url,
      embedUrl: url,
      autoThumbnailUrl: '',
    };
  }

  return {
    supported: false,
    provider: null,
    embedUrl: '',
    autoThumbnailUrl: '',
    reason: 'Unsupported video URL. Use a YouTube link, YouTube Shorts link, Vimeo link, or a direct .mp4 / .webm / .ogg video URL.',
  };
}

export function validateImageUrl(rawUrl = '') {
  const check = validateExternalHttpUrl(rawUrl);
  if (!check.valid) {
    return { valid: false, url: '', reason: check.reason };
  }

  const host = check.parsed.hostname.replace(/^www\./i, '').toLowerCase();
  const pathLower = check.parsed.pathname.toLowerCase();

  // Reject video watch pages when mediaType is IMAGE
  if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'youtu.be' ||
    host === 'vimeo.com' ||
    host === 'player.vimeo.com' ||
    /\.(mp4|webm|ogg|mov|avi)$/i.test(pathLower)
  ) {
    return {
      valid: false,
      url: '',
      reason: 'This looks like a video link. Please switch Media Type to Video or provide an image URL.',
    };
  }

  return { valid: true, url: check.url };
}

export function validateOptionalThumbnailUrl(rawUrl = '') {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return { valid: true, url: '' };
  return validateImageUrl(trimmed);
}
