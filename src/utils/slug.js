export function slugifyText(value = '') {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function isValidSlug(value = '') {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(value).trim());
}

export function normalizeMobile(value = '') {
  return String(value).replace(/\D/g, '').slice(-10);
}

export function normalizeIdentifier(value = '') {
  return String(value).trim().toLowerCase();
}
