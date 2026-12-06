export const SCHEMA_LIMITS = {
  ID_MAX: 128,
  SITE_TITLE_MAX: 80,
  PAGE_TITLE_MAX: 80,
  PAGE_CUSTOM_TITLE_MAX: 120,
  SLUG_MAX: 80,
  ROW_NAME_MAX: 80,
  ROW_HEIGHT_MIN: 120,
  ROW_HEIGHT_MAX: 1200,
  COL_WIDTH_MIN: 5,
  COL_WIDTH_MAX: 100,
  IMAGE_TITLE_MAX: 120,
  IMAGE_DESC_MAX: 1000,
  CATEGORY_MAX: 60,
  TAG_MAX_LEN: 60,
  TAGS_MAX_COUNT: 25,
  KEYWORDS_MAX_COUNT: 25,
  SPECIAL_ROWS_MAX_COUNT: 20,
  CUSTOM_VALUES_MAX_COUNT: 25,
  BG_VALUE_MAX: 1500,
  URL_MAX: 1500,
  DATA_URL_MAX: 900000,
  MAX_FILE_SIZE_BYTES: 25 * 1024 * 1024,
} as const;

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'image/avif',
  'image/bmp',
];

export const ALLOWED_IMAGE_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.svg',
  '.avif',
  '.bmp',
];

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export function isValidEntityId(value: string): boolean {
  return value.length >= 1 && value.length <= SCHEMA_LIMITS.ID_MAX && SAFE_ID_REGEX.test(value);
}

export function generateEntityId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 9);
  const ts = Date.now().toString(36);
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'id';
  return `${cleanPrefix}_${ts}_${rand}`;
}

export function slugify(input: string): string {
  const slug = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SCHEMA_LIMITS.SLUG_MAX);
  return slug || `page-${Date.now().toString(36)}`;
}

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function sanitizeText(value: string, maxLen: number): string {
  return value.replace(/\u0000/g, '').trim().slice(0, maxLen);
}

export function parseCsvTokens(input: string, maxItems: number, maxLen: number): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of input.split(',')) {
    const clean = sanitizeText(part, maxLen);
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      result.push(clean);
      if (result.length >= maxItems) break;
    }
  }
  return result;
}

const SAFE_RASTER_DATA_URL_REGEX =
  /^data:image\/(jpeg|jpg|png|webp|gif|avif|bmp);base64,[A-Za-z0-9+/=]+$/;

export function isSafeRasterDataUrl(url: string): boolean {
  const trimmed = url.trim();
  return trimmed.length <= SCHEMA_LIMITS.DATA_URL_MAX && SAFE_RASTER_DATA_URL_REGEX.test(trimmed);
}

export function isSafeMediaUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/api/files/')) return true;
  if (trimmed.startsWith('/src/assets/')) return true;
  if (trimmed.startsWith('/assets/')) return true;
  if (isSafeRasterDataUrl(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function validateImageFile(file: File): string | null {
  if (!file) return 'No file selected.';
  if (file.size <= 0) return 'File is empty.';
  if (file.size > SCHEMA_LIMITS.MAX_FILE_SIZE_BYTES) {
    return `${file.name} exceeds the 25 MB limit.`;
  }
  const lowerName = file.name.toLowerCase();
  const hasValidExt = ALLOWED_IMAGE_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const mime = file.type.toLowerCase();
  const hasValidMime = ALLOWED_IMAGE_MIME_TYPES.includes(mime);
  if (!hasValidMime && !hasValidExt) {
    return `${file.name} is not a supported image format (JPG, JPEG, PNG, WEBP, GIF, SVG, AVIF, BMP).`;
  }
  return null;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}
