# ABLE Heat Engineering — Website and Accounting Workspace

This package combines the **Sign In / Create Account frontend** from the first archive with the accounting workspace and server functionality from the second archive.

## Project structure

```text
public/                    Public website and account UI
  index.html               Home, About Us, Features, Contact
  auth.html                Sign In and Create Account screens
  assets/css/              Public and account styles
  assets/js/               Public navigation and account UI scripts

workspace/                 Existing accounting workspace UI
  index.html
  assets/css/
  assets/js/workspace.js   Existing menus and accounting workflows

src/server/                Server-side security and API modules
  middleware/              Security headers and Supabase token verification
  routes/                  Google Sheets API routes
  services/                Google Apps Script request validation/proxy

database/                  Supabase schema starter (no seeded records)
docs/                      Architecture and setup notes
server.js                  Express application entry point
```


## Visual theme

The frontend uses a black stage with a cobalt-blue glow, heavy condensed headlines (Anton), a blue script accent (Mrs Saint Delafield) and Manrope for body text. Fonts are self-hosted in `public/assets/fonts/`, so no external font service is needed.

- `public/assets/css/theme.css` holds the shared fonts, colour tokens and pill buttons.
- `public/assets/css/site.css` styles the home page; `auth.css` styles Sign In and Create Account.
- `workspace/assets/css/workspace.css` uses the same palette through its colour variables (dark and light themes).

**Motion:** the home page has a staged hero entrance, scroll-triggered reveals, parallax on the background word, a scroll progress line and a pointer spotlight on cards (`public/assets/js/motion.js`). Sign In / Create Account have entrance animations (CSS only). All motion is switched off when the visitor's system has "reduce motion" enabled.

Only HTML, CSS and the new `motion.js` were changed for the theme. Server, API, database and JavaScript files are unchanged.

## Run locally

**Requirements:** Node.js 20.6 or later.

1. Install packages:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env`.

3. Start the server:

   ```bash
   npm start
   ```

4. Open `http://localhost:3000`.

The public website and account screens are available. The workspace is at `http://localhost:3000/workspace/`.

## Important: Supabase is not connected yet

You said you will integrate Supabase later. The Firebase files, Firebase SDK imports, Firebase credentials, Firebase rules and Firebase data-sync logic have been removed.

The account screens are currently **frontend UI only**. They do not submit, store or authenticate credentials. The workspace is deliberately locked until a confirmed Supabase session and tenant membership are provided. The `/api/sheets/*` endpoints also fail closed until the server can verify a Supabase access token.

See `docs/supabase-integration.md` and `database/supabase_schema.sql` for the next integration steps.

Sample page previews are included in `sample-images/` (home, sign in, create account and the locked workspace state).

## Existing accounting features retained

The supplied workspace menus and accounting workflows have been retained, including role-scoped views for Owner, Admin, Bookkeeper, Accountant / CA and Viewer; Chart of Accounts; vouchers; expenses; drafts; ledgers; reports; bank reconciliation; parties; GST; TDS; imports/exports; user roles; settings; billing; period controls; and audit logs.

The existing workspace data layer stores its working cache in browser `localStorage`. It is **not yet a server-side database**. Supabase persistence and tenant membership loading must be implemented before production use. No sample customer, vendor, voucher, transaction or report records have been added.

## Security notes

- Express security headers are enabled through Helmet.
- API requests are rate limited.
- The Google Apps Script proxy accepts only the intended HTTPS Google Apps Script host/path and validates redirects.
- The browser cannot provide the Google Sheets shared secret; the server adds it from `.env`.
- Supabase access tokens are checked against the Supabase Auth user endpoint.
- Secrets belong in `.env`, never in frontend files.
- The workspace still has legacy inline event handlers. CSP allows inline scripts for compatibility; see `SECURITY.md` before deploying publicly.
