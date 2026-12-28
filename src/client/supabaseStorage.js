import { supabase } from '/src/supabaseClient.js';

export const APP_FILES_BUCKET = 'app-files';
export const DEFAULT_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const DEFAULT_SIGNED_URL_TTL = 3600;

const ALLOWED_EXT_BY_FEATURE = {
  vouchers: new Set(['pdf', 'png', 'jpg', 'jpeg', 'webp', 'csv', 'xlsx', 'xls', 'xml', 'txt']),
  expenses: new Set(['pdf', 'png', 'jpg', 'jpeg', 'webp', 'csv', 'xlsx', 'xls', 'xml', 'txt']),
  imports: new Set(['csv', 'xlsx', 'xls', 'xml']),
  'bank-statements': new Set(['csv', 'ofx', 'qfx']),
  gstr2b: new Set(['json'])
};

const MIME_BY_EXT = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  csv: 'text/csv',
  txt: 'text/plain',
  xml: 'application/xml',
  json: 'application/json',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ofx: 'application/octet-stream',
  qfx: 'application/octet-stream'
};

function friendlyStorageError(error, action = 'upload') {
  const raw = String((error && error.message) || error || '');
  if (/bucket not found|does not exist/i.test(raw)) {
    return 'Storage bucket "app-files" is not created yet. Run database/05_storage_bucket.sql in your Supabase SQL Editor.';
  }
  if (/row-level security|not authorized|unauthorized|permission denied|forbidden/i.test(raw)) {
    return 'Storage ' + action + ' was blocked by bucket permissions. Run database/05_storage_bucket.sql in your Supabase SQL Editor.';
  }
  if (/payload too large|maximum allowed size|exceeds/i.test(raw)) {
    return 'File exceeds the allowed upload size limit (10 MB).';
  }
  if (/mime type/i.test(raw)) {
    return 'This file type is not allowed by the Storage bucket settings.';
  }
  if (/jwt|token|session/i.test(raw)) {
    return 'Your session has expired. Please sign in again to ' + action + ' files.';
  }
  return raw || ('Unable to ' + action + ' file in Supabase Storage.');
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIGNED_URL_CACHE = new Map();

function randomId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 3) | 8).toString(16);
  });
}

function sanitizeSegment(raw, fallback = 'item') {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

function extractExtension(fileName, featureName) {
  const base = String(fileName || '').trim();
  const dot = base.lastIndexOf('.');
  const rawExt = dot > -1 ? base.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : '';
  const allowed = ALLOWED_EXT_BY_FEATURE[featureName];
  if (!rawExt) {
    throw new Error('Selected file must have a valid file extension.');
  }
  if (allowed && !allowed.has(rawExt)) {
    throw new Error(`File type ".${rawExt}" is not allowed here. Allowed: ${[...allowed].join(', ')}.`);
  }
  return rawExt;
}

function isSafeHttpUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isStoragePath(value, userId = '') {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('\\') || trimmed.startsWith('/')) {
    return false;
  }
  const parts = trimmed.split('/');
  if (parts.length !== 4) return false;
  const [owner, feature, item, file] = parts;
  if (!UUID_PATTERN.test(owner)) return false;
  if (userId && owner !== userId) return false;
  if (!/^[a-z0-9_-]+$/i.test(feature) || !/^[a-z0-9_-]+$/i.test(item)) return false;
  return /^[a-z0-9._-]+$/i.test(file) && file.includes('.');
}

export function isImagePath(filePath) {
  return /\.(png|jpe?g|webp)$/i.test(String(filePath || ''));
}

export function fileNameFromPath(filePath) {
  const str = String(filePath || '');
  const idx = str.lastIndexOf('/');
  return idx >= 0 ? str.slice(idx + 1) : str;
}

function assertValidPath(userId, filePath, requireOwner = false) {
  if (!userId || !UUID_PATTERN.test(userId)) {
    throw new Error('A valid authenticated user session is required.');
  }
  const clean = String(filePath || '').trim();
  if (!isStoragePath(clean, requireOwner ? userId : '')) {
    throw new Error(requireOwner ? 'You can only remove files that you uploaded.' : 'Invalid file path.');
  }
  return clean;
}

export const supabaseStorage = {
  bucket: APP_FILES_BUCKET,
  isStoragePath,
  isImagePath,
  fileNameFromPath,

  async uploadFile({ userId, featureName, itemId, file, maxBytes = DEFAULT_MAX_FILE_BYTES }) {
    if (!userId || !UUID_PATTERN.test(userId)) {
      throw new Error('Sign in with your Supabase account before uploading files.');
    }
    if (!file || typeof file.name !== 'string') {
      throw new Error('Please select a valid file to upload.');
    }
    if (!file.size || file.size <= 0) {
      throw new Error('Selected file is empty. Please choose a file with content.');
    }
    if (file.size > maxBytes) {
      throw new Error(`File exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`);
    }
    const safeFeature = sanitizeSegment(featureName, 'attachments').toLowerCase();
    const safeItem = sanitizeSegment(itemId || randomId(), 'item');
    const ext = extractExtension(file.name, safeFeature);
    const filePath = `${userId}/${safeFeature}/${safeItem}/${randomId()}.${ext}`;

    const contentType = file.type && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(file.type)
      ? file.type
      : (MIME_BY_EXT[ext] || 'application/octet-stream');

    const { data, error } = await supabase.storage
      .from(APP_FILES_BUCKET)
      .upload(filePath, file, {
        cacheControl: '3600',
        contentType,
        upsert: false
      });

    if (error) {
      throw new Error(friendlyStorageError(error, 'upload'));
    }

    const storedPath = (data && data.path) || filePath;
    if (!storedPath.startsWith(`${userId}/`)) {
      throw new Error('Storage returned an unexpected file path.');
    }

    return {
      path: storedPath,
      name: file.name,
      size: file.size,
      contentType
    };
  },

  async getSignedUrl(userId, filePath, expiresIn = DEFAULT_SIGNED_URL_TTL) {
    const clean = assertValidPath(userId, filePath, false);
    const cached = SIGNED_URL_CACHE.get(clean);
    if (cached && cached.expiresAt > Date.now() + 60_000) {
      return cached.url;
    }

    const { data, error } = await supabase.storage
      .from(APP_FILES_BUCKET)
      .createSignedUrl(clean, expiresIn);

    if (error || !data || !data.signedUrl) {
      throw new Error(friendlyStorageError(error || 'Unable to generate a signed download link.', 'download'));
    }
    if (!isSafeHttpUrl(data.signedUrl)) {
      throw new Error('Received an invalid signed URL from Supabase Storage.');
    }

    SIGNED_URL_CACHE.set(clean, {
      url: data.signedUrl,
      expiresAt: Date.now() + expiresIn * 1000
    });
    return data.signedUrl;
  },

  async deleteFile(userId, filePath) {
    const clean = assertValidPath(userId, filePath, true);
    SIGNED_URL_CACHE.delete(clean);
    const { error } = await supabase.storage
      .from(APP_FILES_BUCKET)
      .remove([clean]);
    if (error) {
      throw new Error(friendlyStorageError(error, 'delete'));
    }
    return true;
  },

  async deleteFiles(userId, filePaths) {
    if (!userId || !UUID_PATTERN.test(userId) || !Array.isArray(filePaths)) return 0;
    const valid = [...new Set(
      filePaths
        .map((p) => String(p || '').trim())
        .filter((p) => isStoragePath(p, userId))
    )];
    if (!valid.length) return 0;
    valid.forEach((p) => SIGNED_URL_CACHE.delete(p));
    const { error } = await supabase.storage
      .from(APP_FILES_BUCKET)
      .remove(valid);
    if (error) {
      throw new Error(error.message || 'Unable to remove files from Supabase Storage.');
    }
    return valid.length;
  },

  clearCache() {
    SIGNED_URL_CACHE.clear();
  }
};
