require('dotenv').config();
const express = require('express');
const cors    = require('cors');
const helmet  = require('helmet');

const rateLimit        = require('express-rate-limit');
const db               = require('./db');
const { hashPassword } = require('./services/password');
const authRoutes       = require('./routes/auth');
const policyRoutes     = require('./routes/policy');
const violationsRoutes = require('./routes/violations');
const rulesRoutes      = require('./routes/rules');
const llmsRoutes       = require('./routes/llms');
const dashboardRoutes  = require('./routes/dashboard');
const settingsRoutes   = require('./routes/settings');
const usersRoutes      = require('./routes/users');
const groupsRoutes     = require('./routes/groups');
const searchRoutes     = require('./routes/search');
const ownerRoutes      = require('./routes/owner');
const contactRoutes    = require('./routes/contact');
const devicesRoutes    = require('./routes/devices');
const contextsRoutes   = require('./routes/contexts');
const transfersRoutes  = require('./routes/transfers');
const carryAccessRoutes = require('./routes/carry-access');
const enrolmentKeysRoutes = require('./routes/enrolment-keys');
const { seedOrg }      = require('./services/seedOrg');
const { emailProblem } = require('./services/validation');
const { requireAuth }  = require('./middleware/auth');

const app = express();
app.set('trust proxy', 1); // trust Railway/Cloudflare proxy for X-Forwarded-For

// ── Security headers ──────────────────────────────────────────────────────────
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }, // needed for extension
}));

// ── CORS ──────────────────────────────────────────────────────────────────────
const allowedOrigins = [
  'https://claude.ai',
  'https://chatgpt.com',
  'https://gemini.google.com',
  'https://copilot.microsoft.com',
  'https://chat.deepseek.com',
  'https://perplexity.ai',
  'http://localhost:5173',
  'http://localhost:3000',
  'https://app.hellm.io',
  'https://console.hellm.io',
  'https://hellm.io',
  process.env.FRONTEND_URL,
].filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, curl, Postman, extension)
    if (!origin) return callback(null, true);
    // Allow chrome extensions
    if (/^chrome-extension:\/\//.test(origin)) return callback(null, true);
    if (allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      console.log('[cors] blocked:', origin);
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-admin-secret'],
}));

// ── Body parsing — enforce size limit to prevent payload flooding ──────────────
// /api/contexts carries full transcripts and gets its own, larger limit at its
// mount point; every other route keeps the small global one. requireAuth runs
// BEFORE that parser so anonymous callers never make the server buffer a large body.
const CONTEXTS_PATH = '/api/contexts';
const jsonSmall = express.json({ limit: '64kb' });
app.use((req, res, next) => (req.path.startsWith(CONTEXTS_PATH) ? next() : jsonSmall(req, res, next)));

// ── Routes ────────────────────────────────────────────────────────────────────
app.get('/health', (_req, res) => res.json({ status: 'ok' }));

// Hits the database (ground rule 6). /health above stays static for the platform's
// liveness probe; this one is the readiness signal. Unauthenticated and costs a pool
// checkout per call, so it carries its own limiter (ground rule 11).
const healthLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many health checks. Try again later.' },
});

app.get('/api/health', healthLimiter, async (req, res) => {
  const start = Date.now();
  const base = {
    version: '2.0.0',
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV,
  };
  try {
    await db.query('SELECT 1');
    res.json({ ...base, status: 'ok', db: { ok: true, latency_ms: Date.now() - start } });
  } catch (err) {
    console.error('[health] DB unreachable:', err.message);
    res.status(503).json({ ...base, status: 'degraded', db: { ok: false, latency_ms: Date.now() - start } });
  }
});

// ── One-time setup endpoint ───────────────────────────────────────────────────
// Rate limited to 5 attempts per hour to prevent brute-force on the secret.
const setupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many setup attempts. Try again later.' },
});

app.post('/api/setup', setupLimiter, async (req, res) => {
  // Refuse if SETUP_SECRET is not configured
  if (!process.env.SETUP_SECRET) {
    return res.status(503).json({ error: 'Setup is not configured on this server.' });
  }

  const { secret, email, password, org_name } = req.body;

  if (typeof secret !== 'string' || secret !== process.env.SETUP_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  if (!email || typeof email !== 'string' || !password || typeof password !== 'string') {
    return res.status(400).json({ error: 'email and password are required' });
  }

  if (password.length < 8) {
    return res.status(400).json({ error: 'password must be at least 8 characters' });
  }

  const emailErr = emailProblem(email);
  if (emailErr) {
    return res.status(400).json({ error: emailErr });
  }

  if (org_name !== undefined && (typeof org_name !== 'string' || org_name.trim().length === 0 || org_name.length > 255)) {
    return res.status(400).json({ error: 'org_name must be a non-empty string of at most 255 characters' });
  }

  const cleanEmail = email.toLowerCase().trim();
  const orgName    = org_name ? org_name.trim() : 'heLLM';

  try {
    const hash = await hashPassword(password);

    // Organisation, admin user and default policy are created together or not at
    // all: users.org_id is NOT NULL (019) and an org without its seed makes
    // /api/policy answer with zero rules.
    const result = await db.withTransaction(async (client) => {
      // One-time use: refuse if any admin user already exists. A plain SELECT inside
      // a READ COMMITTED transaction does not serialise two concurrent calls (neither
      // sees the other's uncommitted admin), so take a transaction-scoped advisory
      // lock first: the second caller waits for the first to commit, then sees it.
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('api_setup'))`);
      const existing = await client.query(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`);
      if (existing.rows.length > 0) return { alreadyDone: true };

      const orgRes = await client.query(
        `INSERT INTO organisations (name, admin_email, subscription_status, plan, signup_source)
         VALUES ($1, $2, 'active', 'enterprise', 'invited')
         RETURNING id`,
        [orgName, cleanEmail]
      );
      const orgId = orgRes.rows[0].id;

      const userRes = await client.query(
        `INSERT INTO users (email, password, name, role, status, can_access_console, password_needs_reset, activated_at, org_id)
         VALUES ($1, $2, NULL, 'admin', 'active', true, false, NOW(), $3)
         RETURNING id`,
        [cleanEmail, hash, orgId]
      );

      await client.query(
        `INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, 'owner')`,
        [userRes.rows[0].id, orgId]
      );

      await seedOrg(orgId, { client });
      return { orgId, userId: userRes.rows[0].id };
    });

    if (result.alreadyDone) {
      return res.status(409).json({ error: 'Setup has already been completed.' });
    }

    console.log('[setup] Admin user created:', cleanEmail, 'org:', result.orgId);
    res.json({ success: true, email: cleanEmail, org_id: result.orgId });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A user with that email already exists' });
    }
    console.error('[setup]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.use('/api/auth',       authRoutes);
app.use('/api/devices',    devicesRoutes);
app.use(CONTEXTS_PATH,     requireAuth, express.json({ limit: '2mb' }), contextsRoutes);
app.use('/api/transfers',  transfersRoutes);
app.use('/api/carry-access', carryAccessRoutes);
app.use('/api/enrolment-keys', enrolmentKeysRoutes);
app.use('/api/policy',     policyRoutes);
app.use('/api/violations', violationsRoutes);
app.use('/api/rules',      rulesRoutes);
app.use('/api/llms',       llmsRoutes);
app.use('/api/dashboard',  dashboardRoutes);
app.use('/api/settings',   settingsRoutes);
app.use('/api/users',      usersRoutes);
app.use('/api/groups',     groupsRoutes);
app.use('/api/contact',    contactRoutes);
app.use('/api/search',     searchRoutes);
app.use('/api/owner',      ownerRoutes);

// ── Error handlers ────────────────────────────────────────────────────────────
app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, _req, res, _next) => {
  // Body-parser errors carry a 4xx status and a type; surface them as such rather
  // than as a 500 (an oversized or malformed body is the caller's fault).
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body too large', code: 'payload_too_large' });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON body', code: 'malformed_json' });
  }
  console.error('[error]', err.message);
  res.status(500).json({ error: 'Internal server error' });
});

module.exports = app;
