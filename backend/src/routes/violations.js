const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// ── GET /api/violations/stats ──────────────────────────────────────────────────
router.get('/stats', requireAuth, requireRole('admin'), async (req, res) => {
  const orgId = req.user.org_id;
  try {
    const [totalRes, todayRes, criticalRes, warnRes] = await Promise.all([
      db.query('SELECT COUNT(*)::int AS count FROM violations WHERE org_id = $1', [orgId]),
      db.query(`SELECT COUNT(*)::int AS count FROM violations WHERE org_id = $1 AND created_at >= NOW() - INTERVAL '24 hours'`, [orgId]),
      db.query(`SELECT COUNT(*)::int AS count FROM violations WHERE org_id = $1 AND action = 'hard_block'`, [orgId]),
      db.query(`SELECT COUNT(*)::int AS count FROM violations WHERE org_id = $1 AND action = 'warn'`, [orgId]),
    ]);
    res.json({
      total:    totalRes.rows[0].count,
      today:    todayRes.rows[0].count,
      critical: criticalRes.rows[0].count,
      warnings: warnRes.rows[0].count,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /api/violations/chart-stats ───────────────────────────────────────────
router.get('/chart-stats', requireAuth, requireRole('admin'), async (req, res) => {
  const orgId = req.user.org_id;
  try {
    const [severityRes, typeRes, keywordsRes, llmsRes] = await Promise.all([
      db.query(`SELECT action, COUNT(*)::int as count FROM violations WHERE org_id = $1 GROUP BY action`, [orgId]),
      db.query(`
        SELECT COALESCE(r.rule_type, 'keyword') as type, COUNT(*)::int as count
        FROM violations v LEFT JOIN rules r ON v.rule_id = r.id
        WHERE v.org_id = $1
        GROUP BY type ORDER BY count DESC
      `, [orgId]),
      db.query(`
        SELECT keyword, COUNT(*)::int as count
        FROM violations WHERE org_id = $1
        GROUP BY keyword ORDER BY count DESC LIMIT 5
      `, [orgId]),
      db.query(`
        SELECT
          CASE
            WHEN url LIKE '%claude.ai%'             THEN 'Claude'
            WHEN url LIKE '%chatgpt.com%'           THEN 'ChatGPT'
            WHEN url LIKE '%gemini.google.com%'     THEN 'Gemini'
            WHEN url LIKE '%copilot.microsoft.com%' THEN 'Copilot'
            WHEN url LIKE '%deepseek.com%'          THEN 'DeepSeek'
            WHEN url LIKE '%perplexity.ai%'         THEN 'Perplexity'
          END as name,
          COUNT(*)::int as count
        FROM violations
        WHERE org_id = $1
          AND url IS NOT NULL
          AND url NOT LIKE '%localhost%'
        GROUP BY name HAVING COUNT(*) > 0
        ORDER BY count DESC LIMIT 5
      `, [orgId]),
    ]);
    res.json({
      bySeverity:  severityRes.rows,
      byType:      typeRes.rows,
      topKeywords: keywordsRes.rows,
      topLlms:     llmsRes.rows.filter(r => r.name),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── POST /api/violations — extension: log a violation ─────────────────────────
// PUBLIC (no auth) — extension calls this without a JWT. We derive the org_id
// from the user_email lookup. A violation MUST belong to an org; if the user
// is unknown or has no org, we reject the report.
// POST /api/violations — the extension reports the AUTHENTICATED user's own violation.
// Tenant (org_id) and reporter identity come from the JWT, never from a request-body
// email, so a caller cannot forge violations into another org or impersonate a user.
router.post('/', requireAuth, async (req, res) => {
  const {
    rule_id, keyword, action, url, snippet,
    original_snippet, redacted_snippet,
    user_name,
  } = req.body;

  if (!keyword || !action || typeof keyword !== 'string' || typeof action !== 'string') {
    return res.status(400).json({ error: 'keyword and action are required' });
  }

  const validActions = ['hard_block', 'warn', 'silent_log', 'redact'];
  if (!validActions.includes(action)) {
    return res.status(400).json({ error: `action must be one of: ${validActions.join(', ')}` });
  }

  if (keyword.length > 500 || (url && url.length > 2048) ||
      (snippet && snippet.length > 10000) ||
      (original_snippet && original_snippet.length > 10000) ||
      (redacted_snippet && redacted_snippet.length > 10000) ||
      (user_name && user_name.length > 255)) {
    return res.status(400).json({ error: 'One or more fields exceed maximum allowed length' });
  }

  const safeRuleId = rule_id ? Number(rule_id) : null;
  if (rule_id && (!Number.isInteger(safeRuleId) || safeRuleId < 1)) {
    return res.status(400).json({ error: 'Invalid rule_id' });
  }

  const orgId = req.user.org_id;
  if (!orgId) {
    return res.status(400).json({ error: 'Authenticated user has no organisation' });
  }
  const reporterEmail = req.user.email;

  try {
    // Display name: prefer the body value, else the user's stored name.
    let resolvedName = user_name || null;
    if (!resolvedName) {
      const nameRow = await db.query('SELECT name FROM users WHERE id = $1', [req.user.id]);
      resolvedName = nameRow.rows[0]?.name || null;
    }

    // Belt-and-braces: ensure rule_id (if given) belongs to the caller's org.
    let safeRuleIdScoped = safeRuleId;
    // File-upload events carry no rule id; link them to the org's file rule so
    // the console shows them as file violations.
    if (!safeRuleIdScoped && keyword === 'file_upload') {
      const { rows: [fileRule] } = await db.query(
        `SELECT id FROM rules WHERE org_id = $1 AND rule_type = 'file' ORDER BY id LIMIT 1`, [orgId]
      );
      safeRuleIdScoped = fileRule?.id ?? null;
    }
    if (safeRuleIdScoped) {
      const ruleCheck = await db.query(
        'SELECT 1 FROM rules WHERE id = $1 AND org_id = $2',
        [safeRuleIdScoped, orgId]
      );
      if (!ruleCheck.rows.length) safeRuleIdScoped = null;
    }

    const { rows } = await db.query(
      `INSERT INTO violations
         (org_id, rule_id, keyword, action, url, snippet, original_snippet, redacted_snippet, user_email, user_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, created_at`,
      [orgId, safeRuleIdScoped, keyword, action, url || null, snippet || null,
       original_snippet || null, redacted_snippet || null,
       reporterEmail, resolvedName]
    );
    res.status(201).json({ id: rows[0].id, created_at: rows[0].created_at });
  } catch (err) {
    console.error('[violations]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── DELETE /api/violations/bulk — wipe ALL of caller's org violations ─────────
router.delete('/bulk', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const { rowCount } = await db.query(
      'DELETE FROM violations WHERE org_id = $1',
      [req.user.org_id]
    );
    res.json({ success: true, deleted: rowCount });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── PATCH /api/violations/bulk-status ─────────────────────────────────────────
router.patch('/bulk-status', requireAuth, requireRole('admin'), async (req, res) => {
  const { ids, status } = req.body;
  const validStatus = ['open', 'resolved', 'dismissed'];
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'ids array required' });
  }
  if (!validStatus.includes(status)) {
    return res.status(400).json({ error: `status must be one of: ${validStatus.join(', ')}` });
  }
  try {
    const { rowCount } = await db.query(
      `UPDATE violations SET status = $1 WHERE id = ANY($2::int[]) AND org_id = $3`,
      [status, ids, req.user.org_id]
    );
    res.json({ success: true, updated: rowCount });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── DELETE /api/violations — delete by ids ───────────────────────────────────
router.delete('/', requireAuth, requireRole('admin'), async (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'ids array required' });
  }
  try {
    const { rowCount } = await db.query(
      `DELETE FROM violations WHERE id = ANY($1::int[]) AND org_id = $2`,
      [ids, req.user.org_id]
    );
    res.json({ success: true, deleted: rowCount });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /api/violations — admin: list with filters + pagination ──────────────
router.get('/', requireAuth, requireRole('admin'), async (req, res) => {
  const limit  = Math.min(Number(req.query.limit) || 20, 200);
  const offset = Number(req.query.offset) || 0;
  const { action, status, from, to, search, llm, rule_type } = req.query;
  const orgId = req.user.org_id;

  const conditions = ['v.org_id = $1'];
  const values = [orgId];
  let i = 2;

  if (action)    { conditions.push(`v.action = $${i++}`);                                  values.push(action); }
  if (status)    { conditions.push(`v.status = $${i++}`);                                  values.push(status); }
  if (from)      { conditions.push(`v.created_at >= $${i++}::date`);                       values.push(from); }
  if (to)        { conditions.push(`v.created_at <  $${i++}::date + INTERVAL '1 day'`);    values.push(to); }
  if (search)    { conditions.push(`(v.keyword ILIKE $${i} OR v.snippet ILIKE $${i++})`);  values.push(`%${search}%`); }
  if (rule_type) { conditions.push(`COALESCE(r.rule_type, 'keyword') = $${i++}`);          values.push(rule_type); }
  if (llm) {
    const llmPatterns = {
      claude: '%claude.ai%', chatgpt: '%chatgpt.com%', gemini: '%gemini.google.com%',
      copilot: '%copilot.microsoft.com%', deepseek: '%deepseek.com%', perplexity: '%perplexity.ai%',
    };
    const pattern = llmPatterns[llm.toLowerCase()];
    if (pattern) { conditions.push(`v.url ILIKE $${i++}`); values.push(pattern); }
  }

  const where    = `WHERE ${conditions.join(' AND ')}`;
  const dataVals = [...values, limit, offset];

  try {
    const [dataRes, countRes] = await Promise.all([
      db.query(
        `SELECT v.id, v.rule_id, v.keyword, v.action, v.status, v.url, v.snippet,
                v.original_snippet, v.redacted_snippet, v.created_at,
                v.user_email, v.user_name,
                COALESCE(r.rule_type, 'keyword') AS rule_type, r.notify
         FROM violations v
         LEFT JOIN rules r ON v.rule_id = r.id
         ${where}
         ORDER BY v.created_at DESC
         LIMIT $${i} OFFSET $${i + 1}`,
        dataVals
      ),
      db.query(
        `SELECT COUNT(*)::int AS count
         FROM violations v LEFT JOIN rules r ON v.rule_id = r.id ${where}`,
        values
      ),
    ]);
    res.json({ violations: dataRes.rows, total: countRes.rows[0].count });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── PATCH /api/violations/:id/status ─────────────────────────────────────────
router.patch('/:id/status', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ error: 'Invalid id' });
  }
  const { status } = req.body;
  const valid = ['open', 'resolved', 'dismissed'];
  if (!valid.includes(status)) {
    return res.status(400).json({ error: `status must be one of: ${valid.join(', ')}` });
  }
  try {
    const { rows } = await db.query(
      'UPDATE violations SET status = $1 WHERE id = $2 AND org_id = $3 RETURNING id, status',
      [status, id, req.user.org_id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (err) {
    console.error('[violations]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
