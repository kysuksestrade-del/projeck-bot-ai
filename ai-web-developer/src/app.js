import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import config from './config/env.js';
import apiRouter from './routes/index.js';
import notFoundHandler from './middleware/notFound.js';
import errorHandler from './middleware/errorHandler.js';
import { apiLimiter } from './middleware/rateLimit.js';

const app = express();
const SLUG_PATTERN = /^[a-z0-9-]+$/;

app.disable('x-powered-by');
if (config.trustProxy) {
  // Aktifkan hanya bila berada di belakang reverse proxy tepercaya (HTTPS/Nginx).
  app.set('trust proxy', 1);
}
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: config.isProduction
      ? undefined
      : { directives: { 'upgrade-insecure-requests': null } },
  }),
);
// CORS hanya aktif bila CORS_ORIGIN berisi origin eksplisit (bukan wildcard).
if (config.corsOrigins.length) {
  app.use(cors({ origin: config.corsOrigins }));
}

// Simpan body mentah untuk verifikasi signature webhook WhatsApp (X-Hub-Signature-256).
app.use(
  express.json({
    limit: '1mb',
    verify: (req, res, buf) => {
      req.rawBody = buf;
    },
  }),
);
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

if (config.env !== 'test') {
  app.use(morgan(config.env === 'production' ? 'combined' : 'dev'));
}

app.get('/', (req, res) => {
  res.status(200).json({
    success: true,
    message: `${config.appName} API berjalan.`,
    data: {
      health: '/api/health',
      dashboard: '/admin',
      preview: '/preview/:slug/',
      webhook: '/api/webhooks/whatsapp',
    },
  });
});

// Dashboard admin (HTML/CSS/JS statis; data diambil lewat API dengan x-admin-key)
app.use(
  '/admin',
  express.static(config.dashboardDir, {
    index: 'index.html',
    extensions: ['html'],
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    },
  }),
);

// Pratinjau publik website hasil generate: projects/<slug>/public
app.use('/preview/:slug', (req, res, next) => {
  const slug = req.params.slug;
  if (!SLUG_PATTERN.test(slug) || slug.length > 100) {
    return res.status(400).type('text/plain').send('Slug proyek tidak valid.');
  }

  const publicDir = path.join(config.projectsDir, slug, 'public');
  const resolved = path.resolve(publicDir);
  const projectsRoot = path.resolve(config.projectsDir);
  if (!resolved.startsWith(`${projectsRoot}${path.sep}`)) {
    return res.status(400).type('text/plain').send('Path proyek tidak valid.');
  }

  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    return res.status(404).json({
      success: false,
      error: { code: 404, message: `Pratinjau proyek "${slug}" tidak ditemukan.` },
    });
  }

  // Pastikan URL selalu diakhiri "/" agar path relatif (./styles.css, ./app.js) benar.
  if (req.originalUrl.split('?')[0] === req.baseUrl) {
    const [pathname, query] = req.originalUrl.split('?');
    return res.redirect(301, `${pathname}/${query ? `?${query}` : ''}`);
  }

  return express.static(resolved, {
    index: 'index.html',
    dotfiles: 'deny',
    setHeaders: (response) => {
      response.setHeader('Cache-Control', 'no-cache');
    },
  })(req, res, next);
});

app.use('/api', apiLimiter, apiRouter);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
