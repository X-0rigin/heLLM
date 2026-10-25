// Captured conversations (docs/SCHEMA-MAPPING.md §1.2, §4).
//
//   POST /api/contexts        any authenticated identity (device or password)
//   GET  /api/contexts/:id    same org only; 404 for missing AND foreign ids
//   GET  /api/contexts        admin-gated: it exposes every member's transcripts
//
// Mounted in app.js as `requireAuth, express.json({limit}), router`: every route
// here is authenticated at the mount point (before the larger body parser runs),
// which is why the handlers below do not repeat requireAuth.

const express = require('express');
const db = require('../db');
const { requireRole } = require('../middleware/auth');
const { perUserWriteLimiter } = require('../middleware/limiters');
const { logEvent } = require('../services/audit');
const { canCarry } = require('../services/carry');

const router = express.Router();

// Carry must be enabled for this identity by their org admin (device
// identities on personal workspaces always pass).
async function requireCarry(req, res, next) {
  try {
    const carry = await canCarry(req.user);
    if (!carry.enabled) {
      return res.status(403).json({ error: 'Carry is not enabled for your account', code: 'carry_disabled', source: carry.source });
    }
    next();
  } catch (err) {
    console.error('[contexts] carry check failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
}
const createLimiter = perUserWriteLimiter({ max: 120, what: 'context captures' });

// Transcript bounds (a device identity is free to mint, so size is capped per
// request as well as per hour).
const MAX_TURNS = 1000;
const MAX_CONTENT_BYTES = 1024 * 1024;   // sum of all turn contents
const MAX_METADATA_BYTES = 16 * 1024;

const PLATFORMS = ['claude', 'chatgpt', 'gemini'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Keyset cursor: UTC ISO 8601 with Z suffix, optional fractional seconds.
const UTC_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;

// `cursor` is created_at at full microsecond precision, for keyset pagination;
// res.json would otherwise truncate created_at to milliseconds and skip rows.
const SELECT_COLS = `id, created_at, org_id, user_id, source_platform, raw_content, processed_content,
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor`;

// Admins (and team owners) read every context in the org; everyone else only
// their own. Device identities are never admins.
function readsWholeOrg(user) {
  if (user.auth_kind !== 'password') return false;
  return user.role === 'admin' || (user.role === 'owner' && user.org_kind === 'team');
}

// Returns null when valid, else a message. Mirrors Bearer's envelope schema.
function envelopeProblem(body) {
  if (!body || typeof body !== 'object') return 'body must be an object';
  if (!PLATFORMS.includes(body.source_platform)) return `source_platform must be one of: ${PLATFORMS.join(', ')}`;
  const raw = body.raw_content;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'raw_content must be an object';
  if (typeof raw.version !== 'string') return 'raw_content.version must be a string';
  if (typeof raw.source_platform !== 'string') return 'raw_content.source_platform must be a string';
  if (typeof raw.captured_at !== 'string') return 'raw_content.captured_at must be a string';
  if (!Array.isArray(raw.conversation)) return 'raw_content.conversation must be an array';
  if (raw.conversation.length > MAX_TURNS) return `raw_content.conversation may have at most ${MAX_TURNS} entries`;
  let bytes = 0;
  for (const turn of raw.conversation) {
    if (!turn || typeof turn.role !== 'string' || typeof turn.content !== 'string') {
      return 'raw_content.conversation entries must be {role: string, content: string}';
    }
    bytes += Buffer.byteLength(turn.content);
    if (bytes > MAX_CONTENT_BYTES) return `raw_content.conversation exceeds ${MAX_CONTENT_BYTES} bytes of content`;
  }
  if (!raw.metadata || typeof raw.metadata !== 'object' || Array.isArray(raw.metadata)) return 'raw_content.metadata must be an object';
  if (Buffer.byteLength(JSON.stringify(raw.metadata)) > MAX_METADATA_BYTES) return `raw_content.metadata exceeds ${MAX_METADATA_BYTES} bytes`;
  return null;
}

// ── POST /api/contexts ────────────────────────────────────────────────────────
router.post('/', createLimiter, requireCarry, async (req, res) => {
  const problem = envelopeProblem(req.body);
  if (problem) return res.status(400).json({ error: problem, code: 'validation_failed' });

  const orgId = req.user.org_id;
  if (!orgId) return res.status(409).json({ error: 'Authenticated user has no organisation' });

  try {
    const row = await db.withTransaction(async (client) => {
      const { rows: [ctx] } = await client.query(
        `INSERT INTO contexts (org_id, user_id, source_platform, raw_content)
         VALUES ($1, $2, $3, $4)
         RETURNING ${SELECT_COLS}`,
        [orgId, req.user.id, req.body.source_platform, JSON.stringify(req.body.raw_content)]
      );
      await logEvent({
        client, req,
        orgId, userId: req.user.id,
        eventType: 'context.created', resourceType: 'context', resourceId: ctx.id,
        details: { source_platform: ctx.source_platform, turns: req.body.raw_content.conversation.length },
      });
      return ctx;
    });
    res.status(201).json(row);
  } catch (err) {
    console.error('[contexts] create failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /api/contexts  (admin only: org-wide transcripts) ─────────────────────
router.get('/', requireRole('admin'), async (req, res) => {
  const orgId = req.user.org_id;
  let limit = 50;
  if (req.query.limit !== undefined) {
    limit = Number(req.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({ error: 'limit must be an integer between 1 and 100', code: 'validation_failed' });
    }
  }
  const before = req.query.before;
  if (before !== undefined && (typeof before !== 'string' || !UTC_ISO_RE.test(before))) {
    return res.status(400).json({ error: 'before must be a UTC ISO 8601 timestamp with Z suffix (use the `cursor` of the last row)', code: 'validation_failed' });
  }

  const params = [orgId];
  let where = 'org_id = $1';
  if (before) { params.push(before); where += ` AND created_at < $${params.length}`; }
  params.push(limit);

  try {
    const { rows } = await db.query(
      `SELECT ${SELECT_COLS} FROM contexts WHERE ${where} ORDER BY created_at DESC, id DESC LIMIT $${params.length}`,
      params
    );
    res.json({ contexts: rows, count: rows.length });
  } catch (err) {
    console.error('[contexts] list failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /api/contexts/:id ─────────────────────────────────────────────────────
// Role-agnostic by design: the extension fetches the contexts it created, so any
// member may read their OWN rows; admins read any row in the org. 404 for
// missing, foreign and other members' ids alike (no probing).
router.get('/:id', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Context not found', code: 'context_not_found' });
  try {
    const { rows } = await db.query(
      `SELECT ${SELECT_COLS} FROM contexts WHERE id = $1 AND org_id = $2 AND (user_id = $3 OR $4::boolean)`,
      [req.params.id, req.user.org_id, req.user.id, readsWholeOrg(req.user)]
    );
    if (!rows.length) return res.status(404).json({ error: 'Context not found', code: 'context_not_found' });
    res.json(rows[0]);
  } catch (err) {
    console.error('[contexts] get failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
