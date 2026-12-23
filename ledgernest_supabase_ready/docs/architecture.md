# Architecture

## Runtime request flow

```text
Browser
  ├── GET /                  -> public/index.html
  ├── GET /auth.html         -> sign-in/create-account UI
  ├── GET /workspace/        -> existing accounting workspace shell
  └── POST /api/sheets/*
        ├── API rate limit
        ├── same-origin check
        ├── Supabase access-token verification
        └── allow-listed Google Apps Script proxy
```

## Separation of concerns

- `public/` contains the public-facing marketing pages and account form presentation.
- `workspace/` contains the existing accounting UI and module logic.
- `src/server/middleware/` contains request security and authentication checks.
- `src/server/routes/` contains API route handlers.
- `src/server/services/` contains the upstream Apps Script integration and URL validation.
- `database/` contains a starter Supabase schema. It is not automatically applied.

## Data note

The source project labels its client-side service object as a backend layer, but its accounting data is stored in the browser's `localStorage`. The Node server currently proxies Google Apps Script requests; it does not provide the full accounting database. The workspace UI and business rules are retained, but the database migration to Supabase remains a separate integration task.
