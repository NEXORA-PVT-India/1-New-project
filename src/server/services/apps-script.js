const ALLOWED_SCRIPT_HOSTS = new Set(['script.google.com', 'script.googleusercontent.com']);

function validateAppsScriptUrl(rawUrl) {
  let u;
  try {
    u = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('Enter a valid Google Apps Script Web App URL');
  }
  if (u.protocol !== 'https:' || u.username || u.password) {
    throw new Error('Web App URL must use HTTPS without embedded credentials');
  }
  if (u.hostname.toLowerCase() !== 'script.google.com' || !u.pathname.startsWith('/macros/s/')) {
    throw new Error('URL must be a Google Apps Script Web App URL (https://script.google.com/macros/s/.../exec)');
  }
  if (/\/dev\/?$/i.test(u.pathname)) {
    throw new Error('Use the deployed /exec Web App URL instead of /dev. Click Deploy → Manage deployments → copy the Web app URL ending in /exec.');
  }
  if (/\/edit\/?$/i.test(u.pathname)) {
    throw new Error('That is the script editor link. Click Deploy → New deployment → Web app and paste the URL ending in /exec.');
  }
  return u.toString();
}

function validateRedirectUrl(rawUrl) {
  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    throw new Error('Invalid redirect URL from Google Apps Script');
  }
  const host = u.hostname.toLowerCase();
  if (host === 'accounts.google.com') {
    const err = new Error('Google Sign-In required. In Apps Script click Deploy → Manage deployments → Edit → set "Who has access" to "Anyone" and deploy a new version.');
    err.code = 'AUTH_REQUIRED';
    throw err;
  }
  if (u.protocol !== 'https:' || u.username || u.password || !ALLOWED_SCRIPT_HOSTS.has(host)) {
    throw new Error('Blocked unexpected redirect host from Apps Script response');
  }
  return u.toString();
}

function extractHtmlError(html) {
  const visible = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (/Script function not found:\s*doGet/i.test(visible)) {
    return {
      code: 'MISSING_DOGET',
      error: 'Web App reached, but doGet() is missing in the deployed version. Paste the latest connector script, Save, then click Deploy → Manage deployments → Edit → Version: New version → Deploy.'
    };
  }
  if (/Script function not found:\s*doPost/i.test(visible)) {
    return {
      code: 'MISSING_DOPOST',
      error: 'Web App reached, but doPost() is missing in the deployed version. Paste the latest connector script, Save, then click Deploy → Manage deployments → Edit → Version: New version → Deploy.'
    };
  }
  if (/You need permission|Request access|do not have permission/i.test(visible)) {
    return {
      code: 'PERMISSION_DENIED',
      error: 'Google Sheets permission denied. Open the script inside your target Google Sheet (Extensions → Apps Script), run doGet once to authorize, and deploy with "Execute as: Me" and "Who has access: Anyone".'
    };
  }
  if (/Sorry, unable to open the file|Page Not Found|404/i.test(visible)) {
    return {
      code: 'NOT_FOUND',
      error: 'Web App deployment not found. Check that the URL ends in /exec and belongs to an active deployment.'
    };
  }
  if (/Sign in|ServiceLogin|Google Accounts/i.test(visible)) {
    return {
      code: 'AUTH_REQUIRED',
      error: 'Google Sign-In required. Set Apps Script Web App "Who has access" to "Anyone" and deploy a new version.'
    };
  }
  return {
    code: 'HTML_RESPONSE',
    error: visible ? 'Apps Script error: ' + visible.slice(0, 240) : 'Google Apps Script returned an HTML page instead of JSON.'
  };
}

async function callAppsScript(startUrl, method, bodyObj) {
  let currentUrl = validateAppsScriptUrl(startUrl);
  let currentMethod = method;
  let currentBody = bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35000);

  try {
    for (let hop = 0; hop < 8; hop++) {
      const headers = { Accept: 'application/json, text/plain, */*' };
      if (currentMethod === 'POST' && currentBody !== undefined) {
        headers['Content-Type'] = 'text/plain;charset=utf-8';
      }
      const upstream = await fetch(currentUrl, {
        method: currentMethod,
        headers,
        body: currentMethod === 'POST' ? currentBody : undefined,
        redirect: 'manual',
        signal: controller.signal
      });

      if ([301, 302, 303, 307, 308].includes(upstream.status)) {
        const loc = upstream.headers.get('location');
        if (!loc) {
          return { ok: false, code: 'REDIRECT_ERROR', error: 'Google Apps Script returned an incomplete redirect' };
        }
        currentUrl = validateRedirectUrl(new URL(loc, currentUrl).toString());
        if ([301, 302, 303].includes(upstream.status)) {
          currentMethod = 'GET';
          currentBody = undefined;
        }
        continue;
      }

      const ct = (upstream.headers.get('content-type') || '').toLowerCase();
      const text = await upstream.text();
      try {
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === 'object') {
          if (!upstream.ok && parsed.ok === undefined) parsed.ok = false;
          return parsed;
        }
      } catch {
        // Non-JSON response handled below
      }

      if (ct.includes('text/html') || /^\s*<!doctype|^\s*<html/i.test(text)) {
        return { ok: false, ...extractHtmlError(text), status: upstream.status };
      }

      return {
        ok: false,
        code: 'UPSTREAM_ERROR',
        status: upstream.status,
        error: text ? text.slice(0, 240) : `Google Apps Script returned HTTP ${upstream.status}`
      };
    }

    return { ok: false, code: 'TOO_MANY_REDIRECTS', error: 'Too many redirects from Google Apps Script' };
  } catch (err) {
    if (err && err.name === 'AbortError') {
      return { ok: false, code: 'TIMEOUT', error: 'Timed out waiting for Google Apps Script response (35s). Try again or check Apps Script Executions logs.' };
    }
    if (err && err.code === 'AUTH_REQUIRED') {
      return { ok: false, code: 'AUTH_REQUIRED', error: err.message };
    }
    return { ok: false, code: 'NETWORK_ERROR', error: err?.message || 'Could not reach Google Apps Script Web App' };
  } finally {
    clearTimeout(timer);
  }
}


export { validateAppsScriptUrl, callAppsScript };
