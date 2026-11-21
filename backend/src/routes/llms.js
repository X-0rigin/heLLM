const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

const VALID_STATUSES = ['allowed', 'blocked', 'warn'];
const VALID_ACTIONS = ['hard_block', 'redirect'];
const NAME_MAX = 80;
const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

// "https://Chat.Mistral.ai/app" → "chat.mistral.ai". The extension matches this
// host and its subdomains, so only a bare hostname is stored.
function normaliseDomain(raw) {
  if (typeof raw !== 'string') return null;
  let s = raw.trim().toLowerCase();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(s)) s = `https://${s}`;
  let host;
  try { host = new URL(s).hostname; } catch { return null; }
  host = host.replace(/^www\./, '').replace(/\.$/, '');
  return HOSTNAME.test(host) ? host : null;
}

// Redirect targets are loaded by the extension on the AI site, so only
// http(s) URLs are accepted.
function redirectProblem(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? null : 'redirect_to must be an http(s) URL';
  } catch { return 'redirect_to must be a valid URL'; }
}

// Shared validation for create and update. Returns { error } or { values }.
function readPlatform(body, { partial }) {
  const out = {};
  if (!partial || body.name !== undefined) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > NAME_MAX) return { error: `name is required (up to ${NAME_MAX} characters)` };
    out.name = name;
  }
  if (!partial || body.domain !== undefined) {
    const domain = normaliseDomain(body.domain);
    if (!domain) return { error: 'domain must be a hostname such as chat.mistral.ai' };
    out.domain = domain;
  }
  if (body.status !== undefined || !partial) {
    const status = body.status ?? 'allowed';
    if (!VALID_STATUSES.includes(status)) return { error: `status must be one of: ${VALID_STATUSES.join(', ')}` };
    out.status = status;
  }
  if (body.action_on_block !== undefined || !partial) {
    const action = body.action_on_block ?? 'hard_block';
    if (!VALID_ACTIONS.includes(action)) return { error: `action_on_block must be one of: ${VALID_ACTIONS.join(', ')}` };
    out.action_on_block = action;
  }
  if (body.redirect_to !== undefined || !partial) {
    const target = typeof body.redirect_to === 'string' ? body.redirect_to.trim() : '';
    if (target) {
      const problem = redirectProblem(target);
      if (problem) return { error: problem };
    }
    out.redirect_to = target || null;
  }
  if (out.action_on_block === 'redirect' && !partial && !out.redirect_to) {
    return { error: 'redirect_to is required when action_on_block is redirect' };
  }
  return { values: out };
}

// GET /api/llms — list LLMs for the caller's org.
// Any authenticated role (the extension popup reads this), but org-scoped and
// fail-closed if the user has no org — consistent with GET /api/policy.
router.get('/', requireAuth, async (req, res) => {
  if (!req.user.org_id) {
    return res.status(409).json({ error: 'Authenticated user has no organisation' });
  }
  try {
    const { rows } = await db.query(
      'SELECT * FROM llms WHERE org_id = $1 ORDER BY id ASC',
      [req.user.org_id]
    );
    res.json({ llms: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/llms/activity — admin: violations in the last 14 days and the most
// recent violation per platform. A violation belongs to the most specific
// platform whose domain matches its page host (the extension's rule).
router.get('/activity', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const { rows } = await db.query(`
      WITH hosts AS (
        SELECT id, created_at, lower(substring(url from '^[a-zA-Z][a-zA-Z0-9+.-]*://([^/:?#]+)')) AS host
          FROM violations WHERE org_id = $1 AND url IS NOT NULL
      ),
      matched AS (
        SELECT DISTINCT ON (h.id) h.id, h.created_at, l.id AS llm_id
          FROM hosts h
          JOIN llms l ON l.org_id = $1 AND (h.host = l.domain OR right(h.host, length(l.domain) + 1) = '.' || l.domain)
         ORDER BY h.id, length(l.domain) DESC
      )
      SELECT l.id,
             COUNT(m.id) FILTER (WHERE m.created_at >= NOW() - INTERVAL '14 days')::int AS violations_14d,
             MAX(m.created_at) AS last_violation_at
        FROM llms l LEFT JOIN matched m ON m.llm_id = l.id
       WHERE l.org_id = $1
       GROUP BY l.id ORDER BY l.id`, [req.user.org_id]);
    res.json({ activity: rows });
  } catch (err) {
    console.error('[llms]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/llms — add a platform to the caller's org
router.post('/', requireAuth, requireRole('admin'), async (req, res) => {
  const { error, values: v } = readPlatform(req.body, { partial: false });
  if (error) return res.status(400).json({ error, code: 'validation_failed' });
  try {
    const { rows } = await db.query(
      `INSERT INTO llms (org_id, name, domain, status, action_on_block, redirect_to)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [req.user.org_id, v.name, v.domain, v.status, v.action_on_block, v.redirect_to]
    );
    res.status(201).json({ llm: rows[0] });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'That domain is already in the list', code: 'duplicate' });
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/llms/:id
router.delete('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid id' });

  try {
    const { rowCount } = await db.query(
      'DELETE FROM llms WHERE id = $1 AND org_id = $2',
      [id, req.user.org_id]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'LLM not found' });
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/llms/:id — any of name, domain, status, action_on_block, redirect_to
router.patch('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid id' });

  const { error, values } = readPlatform(req.body, { partial: true });
  if (error) return res.status(400).json({ error, code: 'validation_failed' });
  const keys = Object.keys(values);
  if (!keys.length) return res.status(400).json({ error: 'Nothing to update' });

  try {
    const llm = await db.withTransaction(async (c) => {
      const { rows: [cur] } = await c.query('SELECT * FROM llms WHERE id = $1 AND org_id = $2 FOR UPDATE', [id, req.user.org_id]);
      if (!cur) return null;
      const merged = { ...cur, ...values };
      if (merged.action_on_block === 'redirect' && !merged.redirect_to) {
        const err = new Error('redirect_to is required when action_on_block is redirect');
        err.status = 400;
        throw err;
      }
      const sets = keys.map((k, i) => `${k} = $${i + 1}`);
      const { rows } = await c.query(
        `UPDATE llms SET ${sets.join(', ')} WHERE id = $${keys.length + 1} RETURNING *`,
        [...keys.map(k => values[k]), id]
      );
      return rows[0];
    });
    if (!llm) return res.status(404).json({ error: 'LLM not found' });
    res.json({ llm });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message, code: 'validation_failed' });
    if (err.code === '23505') return res.status(409).json({ error: 'That domain is already in the list', code: 'duplicate' });
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
