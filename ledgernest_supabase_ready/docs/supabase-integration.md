# Supabase integration checklist

Supabase has **not** been connected in this package. No project URL, key, auth configuration or test records have been fabricated.

## 1. Create the Supabase project

1. Create a Supabase project.
2. Enable email/password sign-in.
3. Enable email confirmation.
4. Add the production domain to the Supabase Auth URL configuration.
5. Run `database/supabase_schema.sql` in the SQL Editor.
6. Review every RLS policy against the application's real role requirements.

## 2. Configure the server

Set these environment values in the hosting provider:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `GOOGLE_SHEETS_SECRET` only if your deployed Apps Script checks a shared secret.

`SUPABASE_ANON_KEY` is used by the server to validate bearer access tokens at `/auth/v1/user`. Do not place a service-role key in browser code.

## 3. Connect the account UI

Wire `public/auth.html` forms to the Supabase browser client:

- Sign in: `signInWithPassword`
- Create account: `signUp`
- Password recovery: `resetPasswordForEmail`
- Sign out: `signOut`

After sign-in, require email confirmation and fetch the user's workspace membership. Do not create a business workspace solely from browser-submitted role data.

## 4. Bridge the workspace

The retained workspace expects an authenticated tenant context. When Supabase integration is added, the adapter must:

- Set `window.__SUPABASE_CLIENT__` to the initialized Supabase browser client.
- Set `window.__SUPABASE_SESSION__` to the current Supabase session.
- Load the workspace row and membership from Supabase, and map the role to one of `OWNER`, `ADMIN`, `BOOKKEEPER`, `ACCOUNTANT`, or `VIEWER`.
- Hydrate the workspace's tenant-scoped business data from Supabase tables.
- Only then set the compatible `db.session` workspace context and call the workspace render function.
- Clear the in-memory workspace context on sign-out.

The browser-side `isEmailVerifiedOk()` check is a display gate only. Every database query and every write must also be protected by Supabase RLS. Client-side code is not a security boundary.

## 5. Move records out of localStorage

The current app's business service logic uses a local browser cache. Migrate that model into Supabase tables before using the app across multiple devices or users. Add tenant-scoped policies for every table and test cross-tenant access with separate users.

## 6. Verify before launch

- A signed-out visitor cannot call protected APIs.
- An unconfirmed email cannot call protected APIs.
- A Viewer cannot insert or update accounting records.
- A user from workspace A cannot read or change workspace B.
- User invitations and role changes are authorized server-side.
- Google Sheets sync rejects arbitrary URLs and user-supplied shared secrets.
- No service-role key, private token or Apps Script secret appears in page source or browser storage.
