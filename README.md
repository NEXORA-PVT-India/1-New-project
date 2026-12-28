# ABLE Heat Engineering — Accounting Workspace

A full-stack accounting workspace built with Express, vanilla JavaScript, and Supabase (Auth, PostgreSQL with Row Level Security, and private file Storage), plus Google Sheets Apps Script sync.

## Project Structure

```text
├── server.js               Express server entry point (port 3000)
├── package.json            Scripts and dependencies
├── .env.example            Optional server environment variable placeholders
├── public/                 Public website & sign-in page
│   ├── index.html          Home page
│   ├── about.html          About page
│   ├── features.html       Features page
│   ├── contact.html        Contact page
│   ├── auth.html           Sign in / create account page
│   └── assets/
│       ├── css/            theme.css, site.css, auth.css
│       ├── fonts/          Local web fonts (.woff2)
│       └── js/             site.js, motion.js, auth.js
├── workspace/              Authenticated accounting workspace
│   ├── index.html          Workspace shell
│   └── assets/
│       ├── css/            workspace.css, workspace-security.css
│       └── js/             workspace.js, supabase-bridge.js
├── src/
│   ├── client/             Supabase browser modules
│   │   ├── supabaseClient.js
│   │   ├── supabaseData.js
│   │   └── supabaseStorage.js
│   └── server/             Express backend modules
│       ├── middleware/     security.js, supabase-auth.js
│       ├── routes/         sheets.js, admin.js
│       └── services/       apps-script.js
└── database/               Supabase SQL scripts (run in order)
    ├── 01_schema.sql
    ├── 02_team_rls.sql
    ├── 03_email_verification_rls.sql
    ├── 04_storage_columns.sql
    └── 05_storage_bucket.sql
```

## Database Setup (Supabase SQL Editor)

Run the files in `database/` once in numerical order (`01_schema.sql` through `05_storage_bucket.sql`).

## Scripts

- `npm start` — Run production server (reads `.env` if present)
- `npm run dev` — Run development server
- `npm run check` — Syntax check all server and client scripts
