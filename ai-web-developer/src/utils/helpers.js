import { badRequest } from './errors.js';

export function parseId(value, label = 'ID') {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw badRequest(`${label} tidak valid.`);
  }
  return id;
}

export function parsePagination(queryObject = {}, { defaultLimit = 20, maxLimit = 100 } = {}) {
  const rawPage = Number.parseInt(queryObject.page, 10);
  const rawLimit = Number.parseInt(queryObject.limit, 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, maxLimit) : defaultLimit;

  return {
    page,
    limit,
    offset: (page - 1) * limit,
    meta(total) {
      return {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      };
    },
  };
}

export function pickDefined(source = {}, fields = []) {
  const result = {};
  for (const field of fields) {
    if (source[field] !== undefined) result[field] = source[field];
  }
  return result;
}

export function toJsonParam(value) {
  if (value === undefined || value === null) return null;
  return JSON.stringify(value);
}

export function parseJson(value, fallback = null) {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function slugify(text, fallback = 'project') {
  const slug = String(text ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return slug || fallback;
}

export function truncate(text, max = 255) {
  const value = String(text ?? '');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email ?? '').trim());
}

export function requireString(value, fieldName, { min = 1, max = 5000 } = {}) {
  if (typeof value !== 'string' || value.trim().length < min) {
    throw badRequest(`${fieldName} wajib diisi (minimal ${min} karakter).`);
  }
  const trimmed = value.trim();
  if (trimmed.length > max) {
    throw badRequest(`${fieldName} maksimal ${max} karakter.`);
  }
  return trimmed;
}

export function optionalString(value, fieldName, { max = 5000 } = {}) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw badRequest(`${fieldName} harus berupa teks.`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw badRequest(`${fieldName} maksimal ${max} karakter.`);
  return trimmed === '' ? null : trimmed;
}

export function normalizePhone(raw) {
  let digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
  return digits;
}

export function isUniqueViolation(error) {
  return error?.code === 'ER_DUP_ENTRY';
}

export function formatDateTimeForFile(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`;
}
