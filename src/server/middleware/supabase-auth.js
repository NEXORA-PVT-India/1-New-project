import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function normalizeSupabaseUrl(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '');
  if (!cleaned) return '';
  try {
    const parsed = new URL(cleaned);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.origin : '';
  } catch {
    return '';
  }
}

function loadPublicClientConfig() {
  try {
    const clientPath = path.resolve(__dirname, '../../client/supabaseClient.js');
    const source = fs.readFileSync(clientPath, 'utf8');
    const urlMatch = source.match(/const\s+SUPABASE_URL\s*=\s*['"]([^'"]+)['"]/);
    const keyMatch = source.match(/const\s+SUPABASE_PUBLIC_KEY\s*=\s*['"]([^'"]+)['"]/);
    return {
      url: urlMatch ? normalizeSupabaseUrl(urlMatch[1]) : '',
      key: keyMatch ? keyMatch[1].trim() : ''
    };
  } catch {
    return { url: '', key: '' };
  }
}

function getSupabaseServerConfig() {
  const envUrl = normalizeSupabaseUrl(process.env.SUPABASE_URL);
  const envKey = String(process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || '').trim();
  if (envUrl && envKey) {
    return { url: envUrl, key: envKey };
  }
  const clientCfg = loadPublicClientConfig();
  return {
    url: envUrl || clientCfg.url,
    key: envKey || clientCfg.key
  };
}

export async function requireSupabaseAuth(req, res, next) {
  const { url: SUPABASE_URL, key: SUPABASE_ANON_KEY } = getSupabaseServerConfig();
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return res.status(503).json({
      ok: false,
      code: 'SUPABASE_NOT_CONFIGURED',
      error: 'Supabase authentication is not configured on this server yet.'
    });
  }

  const match = String(req.get('authorization') || '').match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return res.status(401).json({
      ok: false,
      code: 'UNAUTHENTICATED',
      error: 'A valid Supabase access token is required.'
    });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${match[1].trim()}`,
        Accept: 'application/json'
      },
      signal: controller.signal
    });

    if (!response.ok) {
      return res.status(401).json({
        ok: false,
        code: 'INVALID_TOKEN',
        error: 'The Supabase access token is invalid or expired.'
      });
    }

    const user = await response.json();
    if (!user || typeof user.id !== 'string' || !user.id) {
      return res.status(401).json({
        ok: false,
        code: 'INVALID_IDENTITY',
        error: 'Supabase did not return a valid user identity.'
      });
    }

    if (!user.email_confirmed_at) {
      return res.status(403).json({
        ok: false,
        code: 'EMAIL_NOT_VERIFIED',
        error: 'Your email address is not verified. Please verify your email before continuing.'
      });
    }

    req.authUser = {
      id: user.id,
      email: typeof user.email === 'string' ? user.email : '',
      emailConfirmedAt: user.email_confirmed_at
    };
    return next();
  } catch (error) {
    if (error?.name === 'AbortError') {
      return res.status(502).json({
        ok: false,
        code: 'AUTH_TIMEOUT',
        error: 'Supabase authentication verification timed out.'
      });
    }
    return res.status(502).json({
      ok: false,
      code: 'AUTH_UNAVAILABLE',
      error: 'Could not verify the Supabase session.'
    });
  } finally {
    clearTimeout(timer);
  }
}
