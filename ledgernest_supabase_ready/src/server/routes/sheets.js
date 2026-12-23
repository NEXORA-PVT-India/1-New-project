import express from 'express';
import { requireSupabaseAuth } from '../middleware/supabase-auth.js';
import { requireSameOrigin, sheetsLimiter } from '../middleware/security.js';
import { callAppsScript, validateAppsScriptUrl } from '../services/apps-script.js';

const router = express.Router();
const GOOGLE_SHEETS_SECRET = process.env.GOOGLE_SHEETS_SECRET || '';

router.use(sheetsLimiter, requireSameOrigin, requireSupabaseAuth);

router.post('/test', async (req, res, next) => {
  try {
    const url = validateAppsScriptUrl(req.body?.url);
    const result = await callAppsScript(url, 'GET');
    const status = ['NETWORK_ERROR', 'TIMEOUT'].includes(result.code) ? 502 : 200;
    return res.status(status).json(result);
  } catch (error) {
    if (error?.message) return res.status(400).json({ ok: false, code: 'INVALID_URL', error: error.message });
    return next(error);
  }
});

router.post('/sync', async (req, res, next) => {
  try {
    const url = validateAppsScriptUrl(req.body?.url);
    const incoming = req.body?.payload;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      return res.status(400).json({ ok: false, code: 'INVALID_PAYLOAD', error: 'Sync payload must be a JSON object.' });
    }

    // Never trust a secret supplied by the browser. The server injects the secret
    // from its environment only when one has been configured.
    const payload = { ...incoming };
    delete payload.secret;
    if (GOOGLE_SHEETS_SECRET) payload.secret = GOOGLE_SHEETS_SECRET;

    const result = await callAppsScript(url, 'POST', payload);
    const status = ['NETWORK_ERROR', 'TIMEOUT'].includes(result.code) ? 502 : 200;
    return res.status(status).json(result);
  } catch (error) {
    if (error?.message) return res.status(400).json({ ok: false, code: 'INVALID_URL', error: error.message });
    return next(error);
  }
});

export default router;
