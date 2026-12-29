import express from 'express';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { securityHeaders, apiLimiter } from './src/server/middleware/security.js';
import sheetsRouter from './src/server/routes/sheets.js';
import adminRouter from './src/server/routes/admin.js';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rawPort = Number(process.env.DEFAULT_APP_PORT || process.env.PORT || 3000);
const PORT = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 3000;
const NODE_ENV = process.env.NODE_ENV || 'development';
const publicDir = path.join(__dirname, 'public');
const workspaceDir = path.join(__dirname, 'workspace');
const supabaseUmdPath = path.join(path.dirname(require.resolve('@supabase/supabase-js/package.json')), 'dist', 'umd', 'supabase.js');

const app = express();
app.disable('x-powered-by');
// Trust the single reverse-proxy hop in front of the app (Cloud Run / AI Studio)
// so req.ip and express-rate-limit identify clients accurately without allowing spoofed hops.
const trustProxyHops = Number.isInteger(Number(process.env.TRUST_PROXY)) && process.env.TRUST_PROXY !== ''
  ? Number(process.env.TRUST_PROXY)
  : 1;
app.set('trust proxy', trustProxyHops);

app.use(securityHeaders);
app.use(express.json({ limit: '1mb', strict: true }));
app.use('/api', apiLimiter);

app.get('/api/health', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({
    ok: true,
    service: 'able-heat-workspace',
    supabase: 'configured'
  });
});

app.use('/api/sheets', sheetsRouter);
app.use('/api/admin', adminRouter);

app.get('/src/supabaseClient.js', (_req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(path.join(__dirname, 'src', 'client', 'supabaseClient.js'));
});

app.get('/src/supabaseData.js', (_req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(path.join(__dirname, 'src', 'client', 'supabaseData.js'));
});

app.get('/src/supabaseStorage.js', (_req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(path.join(__dirname, 'src', 'client', 'supabaseStorage.js'));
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
