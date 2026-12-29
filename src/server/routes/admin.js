import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireSameOrigin, sheetsLimiter } from '../middleware/security.js';
import { requireSupabaseAuth } from '../middleware/supabase-auth.js';

const router = express.Router();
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

function getAdminConfig() {
  let envUrl = normalizeSupabaseUrl(process.env.SUPABASE_URL);
  if (!envUrl) {
    try {
      const clientPath = path.resolve(__dirname, '../../client/supabaseClient.js');
      const source = fs.readFileSync(clientPath, 'utf8');
      const urlMatch = source.match(/const\s+SUPABASE_URL\s*=\s*['"]([^'"]+)['"]/);
      if (urlMatch) envUrl = normalizeSupabaseUrl(urlMatch[1]);
    } catch {}
  }
  const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return { url: envUrl, serviceKey };
}

function isEmail(raw) {
  return typeof raw === 'string' && raw.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw);
}

router.get('/status', requireSupabaseAuth, (_req, res) => {
  res.set('Cache-Control', 'no-store');
  const { url, serviceKey } = getAdminConfig();
  return res.json({
    ok: true,
    directPasswordResetReady: Boolean(url && serviceKey)
  });
});

router.post('/role-password', requireSameOrigin, sheetsLimiter, requireSupabaseAuth, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { url, serviceKey } = getAdminConfig();
  if (!url || !serviceKey) {
    return res.status(503).json({
      ok: false,
      code: 'ADMIN_KEY_MISSING',
      error: 'Direct password updates for other members are currently unavailable. Please use Send reset link instead.'
    });
  }

  const targetEmail = String(req.body?.email || '').trim().toLowerCase();
  const newPassword = String(req.body?.password || '');
  const ownerId = String(req.body?.ownerId || req.authUser.id).trim();
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  if (!isEmail(targetEmail)) {
    return res.status(400).json({ ok: false, code: 'INVALID_EMAIL', error: 'Enter a valid team member email address.' });
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    return res.status(400).json({ ok: false, code: 'INVALID_PASSWORD', error: 'New password must be between 8 and 128 characters.' });
  }
  if (!uuidRe.test(ownerId)) {
    return res.status(400).json({ ok: false, code: 'INVALID_WORKSPACE', error: 'Invalid workspace identifier.' });
  }

  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json'
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    // 1. Verify caller is OWNER or ADMIN of the requested workspace
    const callerEmail = String(req.authUser.email || '').trim().toLowerCase();
    const isCallerOwner = req.authUser.id === ownerId;
    if (!isCallerOwner) {
      const callerRes = await fetch(
        `${url}/rest/v1/team_members?select=role&user_id=eq.${encodeURIComponent(ownerId)}&member_email=ilike.${encodeURIComponent(callerEmail)}&limit=1`,
        { headers, signal: controller.signal }
      );
      if (!callerRes.ok) {
        return res.status(502).json({ ok: false, code: 'ROLE_CHECK_FAILED', error: 'Could not verify your workspace permissions.' });
      }
      const callerRows = await callerRes.json();
      const callerRole = Array.isArray(callerRows) && callerRows[0] ? String(callerRows[0].role || '').toUpperCase() : '';
      if (callerRole !== 'OWNER' && callerRole !== 'ADMIN') {
        return res.status(403).json({ ok: false, code: 'FORBIDDEN', error: 'Only Owners and Business Admins can change role passwords.' });
      }
    }

    // 2. Verify target belongs to this workspace team directory
    const memberRes = await fetch(
      `${url}/rest/v1/team_members?select=id,role,is_primary_owner,member_email&user_id=eq.${encodeURIComponent(ownerId)}&member_email=ilike.${encodeURIComponent(targetEmail)}&limit=1`,
      { headers, signal: controller.signal }
    );
    if (!memberRes.ok) {
      return res.status(502).json({ ok: false, code: 'MEMBER_CHECK_FAILED', error: 'Could not verify the team member record.' });
    }
    const memberRows = await memberRes.json();
    const targetMember = Array.isArray(memberRows) && memberRows[0] ? memberRows[0] : null;
    if (!targetMember) {
      return res.status(404).json({ ok: false, code: 'MEMBER_NOT_FOUND', error: 'This email is not assigned to a role in your workspace.' });
    }
    if ((targetMember.is_primary_owner || String(targetMember.role || '').toUpperCase() === 'OWNER') && !isCallerOwner) {
      return res.status(403).json({ ok: false, code: 'OWNER_PROTECTED', error: 'Only the workspace Owner can change the Owner password.' });
    }

    // 3. Locate the target Supabase Auth user by email
    let authUserId = '';
    for (let page = 1; page <= 10; page += 1) {
      const listRes = await fetch(`${url}/auth/v1/admin/users?page=${page}&per_page=100`, {
        headers,
        signal: controller.signal
      });
      if (!listRes.ok) {
        return res.status(502).json({ ok: false, code: 'AUTH_LOOKUP_FAILED', error: 'Could not look up the user account in Supabase Auth.' });
      }
      const listJson = await listRes.json();
      const users = Array.isArray(listJson?.users) ? listJson.users : [];
      const found = users.find((u) => String(u.email || '').trim().toLowerCase() === targetEmail);
      if (found && found.id) {
        authUserId = found.id;
        break;
      }
      if (users.length < 100) break;
    }

    if (!authUserId) {
      return res.status(404).json({
        ok: false,
        code: 'AUTH_USER_MISSING',
        error: 'No login account exists for this email yet. Ask the team member to create their account first or use Send reset link.'
      });
    }

    // 4. Update the target user's password via Supabase Admin Auth API
    const updateRes = await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(authUserId)}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ password: newPassword }),
      signal: controller.signal
    });
    if (!updateRes.ok) {
      return res.status(502).json({ ok: false, code: 'PASSWORD_UPDATE_FAILED', error: 'Supabase Auth rejected the password update.' });
    }

    return res.json({
      ok: true,
      message: `Password updated for ${targetEmail}.`
    });
  } catch (error) {
    if (error?.name === 'AbortError') {
      return res.status(502).json({ ok: false, code: 'TIMEOUT', error: 'Request timed out. Please try again.' });
    }
    return res.status(502).json({ ok: false, code: 'ADMIN_ERROR', error: 'Could not update the role password right now.' });
  } finally {
    clearTimeout(timer);
  }
});

export default router;
