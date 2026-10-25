// Transfers (docs/SCHEMA-MAPPING.md §1.3, §4).
//
//   POST /api/transfers   any authenticated identity; the context must belong to
//                         the caller's org (404 otherwise, never 403: no cross-org
//                         probing). Row + transfer.created audit in one transaction.
//
// Role-agnostic by design: a transfer is the caller's own action on a context
// their org owns.

const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { perUserWriteLimiter } = require('../middleware/limiters');
const { logEvent } = require('../services/audit');
const { canCarry } = require('../services/carry');

const router = express.Router();

async function requireCarry(req, res, next) {
  try {
    const carry = await canCarry(req.user);
    if (!carry.enabled) {
      return res.status(403).json({ error: 'Carry is not enabled for your account', code: 'carry_disabled', source: carry.source });
    }
    next();
  } catch (err) {
    console.error('[transfers] carry check failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
}
const createLimiter = perUserWriteLimiter({ max: 240, what: 'transfers' });

const STATUSES = ['pending', 'success', 'failed', 'blocked'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PLATFORM = 50;
const MAX_ERROR = 2000;

function problem(body) {
  if (!body || typeof body !== 'object') return 'body must be an object';
  if (typeof body.context_id !== 'string' || !UUID_RE.test(body.context_id)) return 'context_id must be a UUID';
  for (const k of ['source_platform', 'target_platform']) {
    if (typeof body[k] !== 'string' || body[k].length === 0 || body[k].length > MAX_PLATFORM) return `${k} must be a non-empty string of at most ${MAX_PLATFORM} characters`;
  }
  if (body.status !== undefined && !STATUSES.includes(body.status)) return `status must be one of: ${STATUSES.join(', ')}`;
  if (body.error_message !== undefined && (typeof body.error_message !== 'string' || body.error_message.length > MAX_ERROR)) return `error_message must be a string of at most ${MAX_ERROR} characters`;
  return null;
}

router.post('/', requireAuth, createLimiter, requireCarry, async (req, res) => {
  const err = problem(req.body);
  if (err) return res.status(400).json({ error: err, code: 'validation_failed' });

  const orgId = req.user.org_id;
  if (!orgId) return res.status(409).json({ error: 'Authenticated user has no organisation' });
  // Bearer's API default is 'success' (the DB default 'pending' is for rows created elsewhere).
  const status = req.body.status ?? 'success';

  try {
    const result = await db.withTransaction(async (client) => {
      const ctx = await client.query('SELECT id FROM contexts WHERE id = $1 AND org_id = $2', [req.body.context_id, orgId]);
      if (!ctx.rowCount) return { notFound: true };

      const { rows: [row] } = await client.query(
        `INSERT INTO transfers (org_id, user_id, context_id, source_platform, target_platform, status, error_message)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [orgId, req.user.id, req.body.context_id, req.body.source_platform, req.body.target_platform, status, req.body.error_message ?? null]
      );
      await logEvent({
        client, req,
        orgId, userId: req.user.id,
        eventType: 'transfer.created', resourceType: 'transfer', resourceId: row.id,
        details: { context_id: row.context_id, source_platform: row.source_platform, target_platform: row.target_platform, status: row.status },
      });
      return { row };
    });
    if (result.notFound) return res.status(404).json({ error: 'Context not found', code: 'context_not_found' });
    res.status(201).json(result.row);
  } catch (e) {
    console.error('[transfers] create failed:', e.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
