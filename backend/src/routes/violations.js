const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { resolveTimezone } = require('../services/timezone');
const { llmCaseSql, llmUrlPattern } = require('../services/llm');
const { queueAlert } = require('../services/alerts');
const { confirmsOrgName } = require('../services/confirm');
const { logEvent } = require('../services/audit');

const router = express.Router();

const STATUSES = ['open', 'resolved', 'dismissed'];
// Review periods, in calendar days of the viewer's timezone. 'today' is 1 day.
const RANGES = { today: 1, '7d': 7, '14d': 14, '30d': 30 };
const NOTE_MAX = 2000;

// One shape for every admin read: the violation, its rule, the user's directory
// record (for the profile link) and the last reviewer.
const VIOLATION_SELECT = `
  SELECT v.id, v.rule_id, v.keyword, v.action, v.status, v.url, v.snippet,
         v.original_snippet, v.redacted_snippet, v.created_at,
         v.user_email, COALESCE(u.name, v.user_name) AS user_name, u.id AS user_id,
         COALESCE(r.rule_type, CASE WHEN v.keyword = 'file_upload' THEN 'file' ELSE 'keyword' END) AS rule_type, r.notify,
         r.keyword AS rule_keyword, r.label AS rule_label, r.match_mode,
         v.review_note, v.reviewed_at, COALESCE(rv.name, rv.email) AS reviewed_by_name,
         v.notify_outcome, v.notified_to, v.notified_at
    FROM violations v
    LEFT JOIN rules r  ON r.id = v.rule_id AND r.org_id = v.org_id
    LEFT JOIN users u  ON u.email = v.user_email AND u.org_id = v.org_id
    LEFT JOIN users rv ON rv.id = v.reviewed_by`;

function parseRange(raw) {
  if (raw === undefined || raw === '') return null;
  return Object.prototype.hasOwnProperty.call(RANGES, raw) ? RANGES[raw] : undefined;
}

// SQL condition: created on or after the first calendar day of the range.
// `tzParam` and `daysParam` are placeholders such as '$2'.
const inRange = (tzParam, daysParam) =>
  `(v.created_at AT TIME ZONE ${tzParam}) >= date_trunc('day', NOW() AT TIME ZONE ${tzParam}) - (${daysParam}::int - 1) * INTERVAL '1 day'`;

// ── GET /api/violations/stats ──────────────────────────────────────────────────
// Sidebar badge. `open` is everything awaiting review; `today` is the viewer's
// calendar day (?tz=<IANA zone>, default UTC).
router.get('/stats', requireAuth, requireRole('admin'), async (req, res) => {
  const orgId = req.user.org_id;
  try {
    const tz = await resolveTimezone(req.query.tz);
    if (!tz) return res.status(400).json({ error: 'tz must be a valid IANA timezone', code: 'validation_failed' });
    const { rows: [row] } = await db.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE (created_at AT TIME ZONE $2) >= date_trunc('day', NOW() AT TIME ZONE $2))::int AS today,
              COUNT(*) FILTER (WHERE status = 'open')::int AS open
         FROM violations WHERE org_id = $1`, [orgId, tz]);
    res.json(row);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /api/violations/summary?range=today|7d|14d|30d&tz= ────────────────────
// The Violations page header: counts by action and status, the trend (hourly
// for today, daily otherwise) and the split by LLM, all for the same range.
router.get('/summary', requireAuth, requireRole('admin'), async (req, res) => {
  const orgId = req.user.org_id;
  const days = parseRange(req.query.range ?? '14d');
  if (!days) return res.status(400).json({ error: `range must be one of: ${Object.keys(RANGES).join(', ')}`, code: 'validation_failed' });
  try {
    const tz = await resolveTimezone(req.query.tz);
    if (!tz) return res.status(400).json({ error: 'tz must be a valid IANA timezone', code: 'validation_failed' });
    const P = [orgId, tz, days];
    const hourly = days === 1;

    const [counts, series, byLlm, monitored] = await Promise.all([
      db.query(`
        SELECT COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE (v.created_at AT TIME ZONE $2) >= date_trunc('day', NOW() AT TIME ZONE $2))::int AS today,
               COUNT(*) FILTER (WHERE v.status = 'open')::int        AS open,
               COUNT(*) FILTER (WHERE v.action = 'hard_block')::int  AS hard_block,
               COUNT(*) FILTER (WHERE v.action = 'warn')::int        AS warn,
               COUNT(*) FILTER (WHERE v.action = 'redact')::int      AS redact,
               COUNT(*) FILTER (WHERE v.action = 'silent_log')::int  AS silent_log
          FROM violations v
         WHERE v.org_id = $1 AND ${inRange('$2', '$3')}`, P),

      db.query(`
        WITH b AS (SELECT date_trunc('day', NOW() AT TIME ZONE $2) AS day_start)
        SELECT to_char(s, ${hourly ? `'YYYY-MM-DD"T"HH24'` : `'YYYY-MM-DD'`}) AS date,
               COUNT(v.*) FILTER (WHERE v.action = 'warn')::int       AS warn,
               COUNT(v.*) FILTER (WHERE v.action = 'redact')::int     AS redact,
               COUNT(v.*) FILTER (WHERE v.action = 'hard_block')::int AS block,
               COUNT(v.*) FILTER (WHERE v.action = 'silent_log')::int AS log
          FROM b,
               generate_series(
                 ${hourly ? `b.day_start, b.day_start + INTERVAL '23 hours', INTERVAL '1 hour'`
                          : `b.day_start - ($3::int - 1) * INTERVAL '1 day', b.day_start, INTERVAL '1 day'`}) AS s
          LEFT JOIN violations v
            ON v.org_id = $1
           AND (v.created_at AT TIME ZONE $2) >= s
           AND (v.created_at AT TIME ZONE $2) <  s + ${hourly ? `INTERVAL '1 hour'` : `INTERVAL '1 day'`}
         GROUP BY s ORDER BY s`, hourly ? [orgId, tz] : P),

      db.query(`
        SELECT ${llmCaseSql('v.url')} AS llm, COUNT(*)::int AS count
          FROM violations v
         WHERE v.org_id = $1 AND ${inRange('$2', '$3')}
         GROUP BY 1 ORDER BY count DESC, llm`, P),

      db.query(`SELECT name FROM llms WHERE org_id = $1 AND status <> 'blocked' ORDER BY id`, [orgId]),
    ]);

    res.json({
      range: req.query.range ?? '14d',
      timezone: tz,
      granularity: hourly ? 'hour' : 'day',
      counts: counts.rows[0],
      series: series.rows,
      by_llm: byLlm.rows,
      monitored_llms: monitored.rows.map(r => r.name),
    });
  } catch (err) {
    console.error('[violations]', err.message);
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
    queueAlert(rows[0].id);
  } catch (err) {
    console.error('[violations]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── DELETE /api/violations/bulk — wipe ALL of caller's org violations ─────────
// Body: { confirm: <organisation name> }. Audited.
router.delete('/bulk', requireAuth, requireRole('admin'), async (req, res) => {
  const orgId = req.user.org_id;
  try {
    const out = await db.withTransaction(async (client) => {
      if (!(await confirmsOrgName(client, orgId, req.body?.confirm))) return null;
      const { rowCount } = await client.query('DELETE FROM violations WHERE org_id = $1', [orgId]);
      await logEvent({ client, req, orgId, userId: req.user.id, eventType: 'violations.cleared', resourceType: 'organisation', resourceId: orgId, details: { deleted: rowCount } });
      return rowCount;
    });
    if (out === null) return res.status(400).json({ error: 'Type the organisation name to confirm', code: 'confirmation_required' });
    res.json({ success: true, deleted: out });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── PATCH /api/violations/bulk-status ─────────────────────────────────────────
// Rows whose status actually changes record the reviewer and time.
router.patch('/bulk-status', requireAuth, requireRole('admin'), async (req, res) => {
  const { ids, status } = req.body;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 1000 || !ids.every(id => Number.isInteger(id) && id > 0)) {
    return res.status(400).json({ error: 'ids must be a non-empty array of up to 1000 violation ids' });
  }
  if (!STATUSES.includes(status)) {
    return res.status(400).json({ error: `status must be one of: ${STATUSES.join(', ')}` });
  }
  try {
    const { rowCount } = await db.query(
      `UPDATE violations
          SET reviewed_at = CASE WHEN status <> $1 THEN NOW() ELSE reviewed_at END,
              reviewed_by = CASE WHEN status <> $1 THEN $4 ELSE reviewed_by END,
              status = $1
        WHERE id = ANY($2::int[]) AND org_id = $3`,
      [status, ids, req.user.org_id, req.user.id]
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
// Filters: action, status, rule_type, llm, user (email), search (term, snippet,
// user), range + tz (calendar days), from/to (dates, used by exports).
router.get('/', requireAuth, requireRole('admin'), async (req, res) => {
  const limit  = Math.min(Math.max(Number(req.query.limit) || 20, 1), 200);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const { action, status, from, to, search, llm, rule_type, user } = req.query;
  const orgId = req.user.org_id;

  const days = parseRange(req.query.range);
  if (days === undefined) {
    return res.status(400).json({ error: `range must be one of: ${Object.keys(RANGES).join(', ')}`, code: 'validation_failed' });
  }

  const conditions = ['v.org_id = $1'];
  const values = [orgId];
  let i = 2;

  if (action)    { conditions.push(`v.action = $${i++}`);                                  values.push(action); }
  if (status)    { conditions.push(`v.status = $${i++}`);                                  values.push(status); }
  if (from)      { conditions.push(`v.created_at >= $${i++}::date`);                       values.push(from); }
  if (to)        { conditions.push(`v.created_at <  $${i++}::date + INTERVAL '1 day'`);    values.push(to); }
  if (user)      { conditions.push(`lower(v.user_email) = lower($${i++})`);                values.push(user); }
  if (rule_type) { conditions.push(`COALESCE(r.rule_type, CASE WHEN v.keyword = 'file_upload' THEN 'file' ELSE 'keyword' END) = $${i++}`);          values.push(rule_type); }
  if (search) {
    conditions.push(`(v.keyword ILIKE $${i} OR v.snippet ILIKE $${i} OR v.original_snippet ILIKE $${i}
                      OR v.user_email ILIKE $${i} OR COALESCE(u.name, v.user_name) ILIKE $${i})`);
    values.push(`%${search}%`); i++;
  }
  if (llm) {
    const pattern = llmUrlPattern(llm);
    if (pattern) { conditions.push(`v.url ILIKE $${i++}`); values.push(pattern); }
  }

  try {
    if (days) {
      const tz = await resolveTimezone(req.query.tz);
      if (!tz) return res.status(400).json({ error: 'tz must be a valid IANA timezone', code: 'validation_failed' });
      conditions.push(inRange(`$${i}`, `$${i + 1}`));
      values.push(tz, days); i += 2;
    }
    const where = `WHERE ${conditions.join(' AND ')}`;
    const [dataRes, countRes] = await Promise.all([
      db.query(`${VIOLATION_SELECT} ${where} ORDER BY v.created_at DESC, v.id DESC LIMIT $${i} OFFSET $${i + 1}`,
        [...values, limit, offset]),
      db.query(`SELECT COUNT(*)::int AS count
                  FROM violations v
                  LEFT JOIN rules r ON r.id = v.rule_id AND r.org_id = v.org_id
                  LEFT JOIN users u ON u.email = v.user_email AND u.org_id = v.org_id
                  ${where}`, values),
    ]);
    res.json({ violations: dataRes.rows, total: countRes.rows[0].count });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

function parseId(raw) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// ── GET /api/violations/:id ──────────────────────────────────────────────────
router.get('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid id' });
  try {
    const { rows } = await db.query(`${VIOLATION_SELECT} WHERE v.id = $1 AND v.org_id = $2`, [id, req.user.org_id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (err) {
    console.error('[violations]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── PATCH /api/violations/:id  { status?, review_note? } ─────────────────────
// A status change records the reviewer and time. An empty note clears it.
router.patch('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid id' });
  const { status } = req.body;
  const hasStatus = status !== undefined;
  const hasNote = Object.prototype.hasOwnProperty.call(req.body, 'review_note');
  if (!hasStatus && !hasNote) {
    return res.status(400).json({ error: 'Provide status or review_note', code: 'validation_failed' });
  }
  if (hasStatus && !STATUSES.includes(status)) {
    return res.status(400).json({ error: `status must be one of: ${STATUSES.join(', ')}`, code: 'validation_failed' });
  }
  let note = null;
  if (hasNote) {
    if (req.body.review_note !== null && typeof req.body.review_note !== 'string') {
      return res.status(400).json({ error: 'review_note must be a string', code: 'validation_failed' });
    }
    note = (req.body.review_note ?? '').trim() || null;
    if (note && note.length > NOTE_MAX) {
      return res.status(400).json({ error: `review_note is limited to ${NOTE_MAX} characters`, code: 'validation_failed' });
    }
  }
  try {
    const { rowCount } = await db.query(
      `UPDATE violations
          SET reviewed_at = CASE WHEN $2::text IS NOT NULL AND status <> $2 THEN NOW() ELSE reviewed_at END,
              reviewed_by = CASE WHEN $2::text IS NOT NULL AND status <> $2 THEN $5 ELSE reviewed_by END,
              status      = COALESCE($2, status),
              review_note = CASE WHEN $3 THEN $4 ELSE review_note END
        WHERE id = $1 AND org_id = $6`,
      [id, hasStatus ? status : null, hasNote, note, req.user.id, req.user.org_id]
    );
    if (!rowCount) return res.status(404).json({ error: 'Not found' });
    const { rows } = await db.query(`${VIOLATION_SELECT} WHERE v.id = $1 AND v.org_id = $2`, [id, req.user.org_id]);
    res.json(rows[0]);
  } catch (err) {
    console.error('[violations]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
