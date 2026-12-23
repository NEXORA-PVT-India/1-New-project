import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';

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

export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { ok: false, code: 'RATE_LIMITED', error: 'Too many requests. Please try again shortly.' }
});

export const sheetsLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { ok: false, code: 'RATE_LIMITED', error: 'Too many sync requests. Please wait a minute and try again.' }
});

// Same-origin protection for browser POST requests. Non-browser clients without
// an Origin header still require a valid Supabase bearer token.
export function requireSameOrigin(req, res, next) {
  const origin = req.get('origin');
  if (!origin) return next();
  try {
    const parsed = new URL(origin);
    if (parsed.host !== req.get('host') || !['https:', 'http:'].includes(parsed.protocol)) {
      return res.status(403).json({ ok: false, code: 'ORIGIN_REJECTED', error: 'Request origin is not allowed.' });
    }
    return next();
  } catch {
    return res.status(403).json({ ok: false, code: 'ORIGIN_REJECTED', error: 'Invalid request origin.' });
  }
}
