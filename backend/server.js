require('dotenv').config({ override: true });
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
// zod not needed directly here; validation lives in utils/validation
const cookieParser = require('cookie-parser');

const interviewRoutes = require('./routes/interviewRoutes');
const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');

const app = express();

// Resolve frontend dist once
const FRONTEND_DIST = path.join(__dirname, '..', 'frontend', 'dist');

// Optional: build frontend at runtime on cold start if dist is missing
// Enable with env BUILD_FRONTEND_ON_START=1 (useful on Render if build step was misconfigured)
function maybeBuildFrontend() {
  try {
    if (process.env.NODE_ENV !== 'production') return;
    if (process.env.BUILD_FRONTEND_ON_START !== '1') return;
    const indexPath = path.join(FRONTEND_DIST, 'index.html');
    if (fs.existsSync(indexPath)) return; // already built
    console.warn('[startup] frontend/dist missing; attempting runtime build (this may take a minute)');
    // Ensure dev deps installed in frontend
    const install = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['--prefix', 'frontend', 'install', '--include=dev'], { stdio: 'inherit' });
    if (install.status !== 0) {
      console.error('Runtime install failed with code', install.status);
      return;
    }
    const build = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build', '--prefix', 'frontend'], { stdio: 'inherit' });
    if (build.status !== 0) {
      console.error('Runtime build failed with code', build.status);
    } else {
      console.log('Runtime frontend build completed');
    }
  } catch (e) {
    console.error('Runtime build error:', e.message);
  }
}

// Try once on startup
maybeBuildFrontend();

// Security & parsers
const corsOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:5174')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
app.use(helmet({
  contentSecurityPolicy: false,
}));
// Apply CORS only to API routes so static assets are not affected
// Use a dynamic delegate so that same-origin requests are always allowed in production
app.use('/api', cors((req, callback) => {
  try {
    const origin = req.header('Origin');
    // Default options (reflect origin when allowed)
    const baseOptions = { credentials: true };

    // No Origin header (curl/Postman/health) – allow
    if (!origin) return callback(null, { ...baseOptions, origin: true });

    // Allow explicit allowlist from env
    if (corsOrigins.includes(origin)) return callback(null, { ...baseOptions, origin: true });

    // Allow same-origin automatically: compare request Host with Origin host
    try {
      const o = new URL(origin);
      const reqHost = req.headers.host; // includes host:port
      if (reqHost && o.host === reqHost) {
        return callback(null, { ...baseOptions, origin: true });
      }
    } catch {}

    // Otherwise, block
    return callback(new Error('Not allowed by CORS'));
  } catch (e) {
    // Fail-open on unexpected errors to avoid taking down the API
    return callback(null, { origin: true, credentials: true });
  }
}));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// Rate limiting
const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api/', limiter);


// Health check
app.get('/api/health', (_req, res) => {
  const hasDist = fs.existsSync(path.join(FRONTEND_DIST, 'index.html'));
  const databaseStates = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  const database = databaseStates[mongoose.connection.readyState] || 'unknown';
  res.json({
    status: database === 'connected' || !process.env.MONGO_URI ? 'ok' : 'degraded',
    service: 'AI Interviewer API',
    database,
    env: {
      mongoUriSet: Boolean(process.env.MONGO_URI),
      geminiKeySet: Boolean(process.env.GEMINI_API_KEY),
      ttsKeySet: Boolean(process.env.GEMINI_TTS_API_KEY),
      codeSandboxKeySet: Boolean(process.env.CODESANDBOX_API_KEY),
      hasFrontendDist: hasDist,
    },
  });
});

// Routes
app.use('/api/interview', interviewRoutes);
app.use('/api/auth', require('./routes/authRoutes'));

// (Production static serving is configured later with a guard to avoid ENOENT when build is missing)

// DB connection (Cloud MongoDB / Atlas). If running tests you can supply MONGO_URI_TEST to isolate data.
const MONGO_URI = (process.env.NODE_ENV === 'test'
  ? (process.env.MONGO_URI_TEST || process.env.MONGO_URI || '')
  : (process.env.MONGO_URI || '')).trim();
function sanitizeMongoUri(raw) {
  try {
    const qIndex = raw.indexOf('?');
    if (qIndex === -1) return raw;
    const base = raw.substring(0, qIndex);
    const q = raw.substring(qIndex + 1);
    const parts = q.split('&').filter(Boolean);
    const pairs = [];
    for (const part of parts) {
      const [k, v] = part.split('=');
      if (k && v !== undefined && v !== '') pairs.push(`${k}=${v}`);
    }
    return pairs.length ? `${base}?${pairs.join('&')}` : base;
  } catch {
    return raw;
  }
}
const MONGO_URI_SANITIZED = sanitizeMongoUri(MONGO_URI);
// Establish connection directly to provided cloud URI
(async () => {
  if (!MONGO_URI_SANITIZED) {
    console.warn('Warning: MONGO_URI not set. Set it in .env to enable persistence.');
    return;
  }
  try {
    await mongoose.connect(MONGO_URI_SANITIZED);
    try {
      const host = new URL(MONGO_URI_SANITIZED.replace('mongodb+srv://', 'http://')).host;
      const hasQuery = MONGO_URI_SANITIZED.includes('?');
      console.log(`MongoDB connected to ${host}${hasQuery ? ' (with query)' : ''}`);
    } catch {
      console.log('MongoDB connected');
    }
  } catch (err) {
    console.error('MongoDB connection error:', err.message);
  }
})();

const PORT = process.env.PORT || 5001;
// Start the HTTP server only when this file is executed directly
// (avoids starting during tests or when imported)
if (require.main === module && process.env.NODE_ENV !== 'test') {
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
}

// Demo user seed (non-test) once connection established
mongoose.connection.once('open', async () => {
  try {
    if (process.env.DEMO_USER_EMAIL && process.env.DEMO_USER_PASSWORD) {
      const User = require('./models/User');
      const bcrypt = require('bcryptjs');
      const lower = process.env.DEMO_USER_EMAIL.toLowerCase();
      let demo = await User.findOne({ email: lower });
      if (!demo) {
        const hash = await bcrypt.hash(process.env.DEMO_USER_PASSWORD, 10);
        demo = await User.create({ email: lower, name: 'Demo User', passwordHash: hash, isOwner: false });
        console.log('Demo user created:', lower);
      }
    }
  } catch (e) {
    console.warn('Demo user seed failed:', e.message);
  }
});

// Lightweight endpoint to advertise demo availability (no password leak)
app.get('/api/auth/demo-info', (_req, res) => {
  if (process.env.DEMO_USER_EMAIL) {
    return res.json({ ok: true, email: process.env.DEMO_USER_EMAIL });
  }
  return res.status(404).json({ ok: false, error: 'No demo configured' });
});

// Graceful test teardown helper to close mongoose to avoid open handle warnings
if (process.env.NODE_ENV === 'production') {
  const distPath = FRONTEND_DIST;
  const indexPath = path.join(distPath, 'index.html');
  const hasIndex = fs.existsSync(indexPath);

  if (hasIndex) {
    app.get(['/login', '/register'], (_req, res) => res.redirect(302, '/'));

    // Serve hashed assets explicitly and do not fall through to SPA for missing files
    app.use('/assets', express.static(path.join(distPath, 'assets'), { maxAge: '1y', immutable: true, fallthrough: false }));
    app.use(express.static(distPath, { maxAge: '1y', immutable: true }));

    // Optional: debug endpoint to list available assets (enable by setting DEBUG_ASSETS=1)
    if (process.env.DEBUG_ASSETS === '1') {
      app.get('/__debug/assets', (_req, res) => {
        try {
          const assetsDir = path.join(distPath, 'assets');
          const files = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir) : [];
          const indexHtml = fs.existsSync(indexPath);
          res.json({ indexHtml, assetsCount: files.length, files });
        } catch (e) {
          res.status(500).json({ error: e.message });
        }
      });
    }

    app.get('*', (req, res) => {
      // Prevent stale cached index.html pointing to old hashed assets
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');
      res.sendFile(indexPath);
    });
  } else {
    // Helpful message when build output is missing (render build misconfigured)
    app.get('*', (_req, res) => {
  res.status(503).send('Build not found. Ensure Render Build Command is "npm install && npm run build" and that the frontend builds to frontend/dist.');
    });
  }
}
