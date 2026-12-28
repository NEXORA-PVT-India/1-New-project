import helmet from 'helmet';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';

export const securityHeaders = helmet({
  xFrameOptions: false,
  crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  crossOriginEmbedderPolicy: false,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      // The legacy workspace templates still use inline event handlers. Remove these
      // only after converting those handlers to addEventListener-based modules.
      scriptSrc: ["'self'", "'unsafe-inline'", 'https://cdn.sheetjs.com'],
      scriptSrcAttr: ["'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
      connectSrc: ["'self'", 'https://*.supabase.co', 'wss://*.supabase.co', 'https://script.google.com', 'https://script.googleusercontent.com'],
      mediaSrc: ["'self'", 'blob:'],
      frameSrc: ["'self'"],
      frameAncestors: ["'self'", 'https://aistudio.google.com', 'https://*.aistudio.google.com', 'https://*.googleusercontent.com', 'https://*.google.com'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"]
    }
  }
});

function extractForwardedIp(headerValue) {
  if (!headerValue || typeof headerValue !== 'string') return '';
  const entries = headerValue.split(',');
  const lastEntry = entries[entries.length - 1] || '';
  const match = lastEntry.match(/for=(?:"?\[?([^;\],"\s]+)\]?"?)/i);
  if (!match || !match[1]) return '';
  const raw = match[1].trim();
  if (!raw || raw.startsWith('_') || raw.toLowerCase() === 'unknown') return '';
  // Strip IPv4 :port suffix while preserving IPv6 addresses
  return raw.includes(':') && raw.split(':').length === 2 ? raw.split(':')[0] : raw;
}

function rateLimitKey(req) {
  const ip = req.ip || extractForwardedIp(req.get('forwarded')) || req.socket?.remoteAddress || 'unknown';
  return ipKeyGenerator(ip);
}

export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: rateLimitKey,
  validate: { forwardedHeader: false },
  message: { ok: false, code: 'RATE_LIMITED', error: 'Too many requests. Please try again shortly.' }
});

export const sheetsLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: rateLimitKey,
  validate: { forwardedHeader: false },
  message: { ok: false, code: 'RATE_LIMITED', error: 'Too many sync requests. Please wait a minute and try again.' }
});

function normalizeHost(raw, fallbackProtocol = 'https:') {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/^"|"$/g, '');
  if (!cleaned) return '';
  try {
    return new URL(`${fallbackProtocol}//${cleaned}`).host.toLowerCase();
  } catch {
    return cleaned.toLowerCase();
  }
}

function getAllowedHosts(req) {
  const hosts = new Set();
  const proto = req.protocol === 'http' ? 'http:' : 'https:';

  const directHost = normalizeHost(req.get('host'), proto);
  if (directHost) hosts.add(directHost);

  const trustProxy = Boolean(req.app?.get('trust proxy'));
  if (trustProxy) {
    const xfh = String(req.get('x-forwarded-host') || '');
    if (xfh) {
      const parts = xfh.split(',');
      const proxyHost = normalizeHost(parts[parts.length - 1], proto);
      if (proxyHost) hosts.add(proxyHost);
    }

    const fwd = String(req.get('forwarded') || '');
    if (fwd) {
      const entries = fwd.split(',');
      const last = entries[entries.length - 1] || '';
      const m = last.match(/host=(?:"([^"]+)"|([^;\s,]+))/i);
      const fwdHost = normalizeHost(m ? (m[1] || m[2]) : '', proto);
      if (fwdHost) hosts.add(fwdHost);
    }
  }

  for (const raw of [process.env.APP_URL, process.env.ALLOWED_ORIGINS]) {
    if (!raw) continue;
    for (const item of String(raw).split(',')) {
      const trimmed = item.trim();
      if (!trimmed) continue;
      try {
        const parsed = /^https?:\/\//i.test(trimmed) ? new URL(trimmed) : new URL(`https://${trimmed}`);
        if (parsed.host) hosts.add(parsed.host.toLowerCase());
      } catch {}
    }
  }

  return hosts;
}

// Same-origin protection for browser POST requests. Non-browser clients without
// an Origin header still require a valid Supabase bearer token.
export function requireSameOrigin(req, res, next) {
  const origin = req.get('origin');
  if (!origin) return next();
  try {
    const parsed = new URL(origin);
    if (!['https:', 'http:'].includes(parsed.protocol)) {
      return res.status(403).json({ ok: false, code: 'ORIGIN_REJECTED', error: 'Request origin is not allowed.' });
    }
    const allowedHosts = getAllowedHosts(req);
    if (!allowedHosts.has(parsed.host.toLowerCase())) {
      return res.status(403).json({ ok: false, code: 'ORIGIN_REJECTED', error: 'Request origin is not allowed.' });
    }
    return next();
  } catch {
    return res.status(403).json({ ok: false, code: 'ORIGIN_REJECTED', error: 'Invalid request origin.' });
  }
}
