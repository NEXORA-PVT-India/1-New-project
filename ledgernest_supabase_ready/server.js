import express from 'express';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { securityHeaders, apiLimiter } from './src/server/middleware/security.js';
import sheetsRouter from './src/server/routes/sheets.js';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.DEFAULT_APP_PORT || 3000);
const NODE_ENV = process.env.NODE_ENV || 'development';
const publicDir = path.join(__dirname, 'public');
const workspaceDir = path.join(__dirname, 'workspace');
const supabaseUmdPath = path.join(path.dirname(require.resolve('@supabase/supabase-js/package.json')), 'dist', 'umd', 'supabase.js');

const app = express();
app.disable('x-powered-by');
// Keep proxy trust disabled by default. Configure a specific trusted proxy in the
// deployment environment before enabling forwarded client IP headers.

app.use(securityHeaders);
app.use(express.json({ limit: '1mb', strict: true }));
app.use('/api', apiLimiter);

app.get('/api/health', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({
    ok: true,
    service: 'able-heat-workspace',
    authentication: process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY ? 'configured' : 'not-configured'
  });
});

app.use('/api/sheets', sheetsRouter);

app.get('/src/supabaseClient.js', (_req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(path.join(__dirname, 'src', 'supabaseClient.js'));
});

app.get('/src/supabaseData.js', (_req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(path.join(__dirname, 'src', 'supabaseData.js'));
});

app.get('/vendor/supabase.js', (_req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(supabaseUmdPath);
});

app.get('/vendor/supabase-esm.js', (_req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.type('application/javascript; charset=utf-8');
  res.send('const { createClient } = globalThis.supabase || {};\nexport { createClient };\nexport default globalThis.supabase;\n');
});

app.get('/workspace', (req, res, next) => {
  if (!req.originalUrl.startsWith('/workspace/')) return res.redirect(308, '/workspace/');
  return next();
});
app.use('/workspace/', express.static(workspaceDir, {
  dotfiles: 'ignore',
  index: 'index.html',
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-store');
    if (filePath.endsWith('.js') || filePath.endsWith('.css')) res.setHeader('X-Content-Type-Options', 'nosniff');
  }
}));

app.use(express.static(publicDir, {
  dotfiles: 'ignore',
  extensions: ['html'],
  index: 'index.html',
  setHeaders(res, filePath) {
    if (filePath.endsWith('auth.html')) res.setHeader('Cache-Control', 'no-store');
    if (filePath.endsWith('.js') || filePath.endsWith('.css')) res.setHeader('X-Content-Type-Options', 'nosniff');
  }
}));

app.use('/api', (_req, res) => {
  res.status(404).json({ ok: false, code: 'NOT_FOUND', error: 'API route not found.' });
});

app.use((error, _req, res, _next) => {
  // Do not return stack traces, request bodies, tokens, or upstream secrets.
  const status = Number.isInteger(error?.status) ? error.status : 500;
  if (NODE_ENV !== 'test') console.error('[server-error]', status, error?.message || 'Unknown error');
  res.status(status).json({
    ok: false,
    code: 'INTERNAL_ERROR',
    error: status >= 500 ? 'An unexpected server error occurred.' : 'The request could not be processed.'
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`ABLE Heat Engineering website listening on port ${PORT}`);
});
