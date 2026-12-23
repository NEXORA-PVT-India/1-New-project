# Security guide

## Current protections

1. **Firebase removed:** no Firebase SDK, project config, authentication endpoint, database rules, or Firebase credential files remain in this project.
2. **Fail-closed auth:** the workspace requires a Supabase-confirmed session contract. The account UI does not pretend to authenticate before Supabase is wired.
3. **Server-side token validation:** `/api/sheets/test` and `/api/sheets/sync` require a bearer access token. The server validates it by calling the configured Supabase Auth `/auth/v1/user` endpoint. A browser-supplied user ID is never treated as proof of identity.
4. **Rate limits:** API and sync calls are rate limited.
5. **Security headers:** Helmet applies content security policy, frame protection, referrer policy and related headers.
6. **Same-origin guard:** browser POST calls to the sheet proxy must use the same origin.
7. **SSRF protection:** Apps Script requests are limited to HTTPS Google Apps Script URLs and known redirect hosts.
8. **Server-only secret:** `GOOGLE_SHEETS_SECRET` is injected by the server; any `secret` value from the browser payload is discarded.
9. **No seeded business records:** no example users, transactions, vouchers, parties or balances are created.

## Before production

- Configure `SUPABASE_URL` and `SUPABASE_ANON_KEY` in the host environment.
- Implement the Supabase browser client and form actions. The current Sign In and Create Account screens are presentation only.
- Load the authenticated user's workspace membership from Supabase and map it to the workspace role context before allowing `workspace.js` to render.
- Move accounting data from `localStorage` to Supabase tables with Row Level Security. Client-side role checks alone are not an authorization boundary. The current server does not expose accounting CRUD endpoints; only the Google Sheets proxy is server-protected today.
- Replace the workspace's inline `onclick`/`onsubmit` handlers and dynamic HTML templates with event listeners and safe DOM updates. The current CSP permits inline scripts for compatibility with the inherited workspace file.
- Move the inherited local TOTP/MFA state to Supabase Auth MFA before production. It currently lives in the browser-side workspace model and is not an independent security boundary.
- Add CSRF protections for any future cookie-based sessions. Current API routes use bearer tokens and same-origin checks.
- Add HTTPS at the reverse proxy/hosting layer, secure backups, monitoring and alerting. The Express app does not trust forwarded IP headers by default; configure only the actual trusted proxy if your hosting layer requires it.
- Review the SQL and role permissions with your security reviewer before production.
- Never add a Supabase service-role key to frontend JavaScript. Only use it in trusted server code when a later requirement genuinely needs it.

## Local browser cache

The original workspace stores its accounting model in browser `localStorage`. On startup, the updated client removes old Firebase auth identifiers, cached Firebase sync metadata and local auth secrets, clears the old session, and preserves existing accounting book records. Back up any important browser-stored records before replacing an existing deployment.

## Reporting

Add your real security contact or reporting mailbox here before publishing the site. No contact address was present in the supplied project, so none has been invented.
