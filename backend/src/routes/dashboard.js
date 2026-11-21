const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { resolveTimezone } = require('../services/timezone');
const { llmCaseSql } = require('../services/llm');

const router = express.Router();

const RANGES = [14, 30, 90];
const RECENT_LIMIT = 6;
const TERMS_LIMIT = 5;
const USERS_LIMIT = 4;

const LLM_CASE = llmCaseSql('url');

// GET /api/dashboard?days=14|30|90&tz=<IANA zone>
// Everything the Overview page shows. Calendar periods (today, this week, this
// month) and daily buckets use the viewer's timezone. "This week" and "this month"
// are compared with the same elapsed span of the previous period, so a Tuesday
// is not measured against a whole previous week.
router.get('/', requireAuth, requireRole('admin'), async (req, res) => {
  const orgId = req.user.org_id;
  const days = req.query.days === undefined ? 14 : Number(req.query.days);
  if (!RANGES.includes(days)) {
    return res.status(400).json({ error: `days must be one of: ${RANGES.join(', ')}`, code: 'validation_failed' });
  }

  try {
    const tz = await resolveTimezone(req.query.tz);
    if (!tz) return res.status(400).json({ error: 'tz must be a valid IANA timezone', code: 'validation_failed' });

    // $1 org, $2 tz. `local_now` is the viewer's wall-clock time.
    const P = [orgId, tz];
    const periods = `
      WITH t AS (SELECT (NOW() AT TIME ZONE $2) AS local_now),
      b AS (
        SELECT date_trunc('day',   local_now) AS day_start,
               date_trunc('week',  local_now) AS week_start,
               date_trunc('month', local_now) AS month_start,
               local_now
          FROM t
      )`;

    const [kpis, series, recent, byLlm, terms, users, rules, range] = await Promise.all([
      db.query(`${periods}
        SELECT
          COUNT(*) FILTER (WHERE lt >= day_start)::int AS today,
          COUNT(*) FILTER (WHERE lt >= day_start - INTERVAL '1 day' AND lt < local_now - INTERVAL '1 day')::int AS yesterday_same_time,
          COUNT(*) FILTER (WHERE lt >= week_start)::int AS week,
          COUNT(*) FILTER (WHERE lt >= week_start - INTERVAL '7 days' AND lt < local_now - INTERVAL '7 days')::int AS prev_week_same_span,
          COUNT(*) FILTER (WHERE lt >= month_start)::int AS month,
          COUNT(*) FILTER (WHERE lt >= month_start - INTERVAL '1 month' AND lt < local_now - INTERVAL '1 month')::int AS prev_month_same_span,
          COUNT(*) FILTER (WHERE lt >= day_start AND action = 'hard_block')::int AS blocks_today
          FROM (SELECT (created_at AT TIME ZONE $2) AS lt, action FROM violations WHERE org_id = $1) v, b`, P),

      db.query(`${periods}
        SELECT to_char(d, 'YYYY-MM-DD') AS date,
               COUNT(v.*) FILTER (WHERE v.action = 'warn')::int       AS warn,
               COUNT(v.*) FILTER (WHERE v.action = 'redact')::int     AS redact,
               COUNT(v.*) FILTER (WHERE v.action = 'hard_block')::int AS block,
               COUNT(v.*) FILTER (WHERE v.action = 'silent_log')::int AS log
          FROM b,
               generate_series(b.day_start - ($3::int - 1) * INTERVAL '1 day', b.day_start, INTERVAL '1 day') AS d
          LEFT JOIN violations v
            ON v.org_id = $1
           AND (v.created_at AT TIME ZONE $2) >= d
           AND (v.created_at AT TIME ZONE $2) <  d + INTERVAL '1 day'
         GROUP BY d ORDER BY d`, [...P, days]),

      db.query(`
        SELECT v.id, v.keyword, v.action, v.url, v.created_at, v.user_email,
               COALESCE(u.name, v.user_name) AS user_name,
               COALESCE(r.rule_type, CASE WHEN v.keyword = 'file_upload' THEN 'file' ELSE 'keyword' END) AS rule_type, r.label AS rule_label
          FROM violations v
          LEFT JOIN rules r ON r.id = v.rule_id AND r.org_id = v.org_id
          LEFT JOIN users u ON u.email = v.user_email AND u.org_id = v.org_id
         WHERE v.org_id = $1
         ORDER BY v.created_at DESC
         LIMIT ${RECENT_LIMIT}`, [orgId]),

      db.query(`${periods}
        SELECT ${LLM_CASE} AS llm, COUNT(*)::int AS count
          FROM violations, b
         WHERE org_id = $1 AND (created_at AT TIME ZONE $2) >= b.week_start
         GROUP BY 1 ORDER BY count DESC`, P),

      db.query(`${periods}
        SELECT keyword, COUNT(*)::int AS count
          FROM violations, b
         WHERE org_id = $1 AND (created_at AT TIME ZONE $2) >= b.day_start - ($3::int - 1) * INTERVAL '1 day'
         GROUP BY keyword ORDER BY count DESC, keyword
         LIMIT ${TERMS_LIMIT}`, [...P, days]),

      db.query(`${periods}
        SELECT v.user_email AS email, COALESCE(MAX(u.name), MAX(v.user_name)) AS name, MAX(u.id) AS user_id,
               COUNT(*)::int AS count
          FROM violations v
          LEFT JOIN users u ON u.email = v.user_email AND u.org_id = v.org_id, b
         WHERE v.org_id = $1 AND v.user_email IS NOT NULL
           AND (v.created_at AT TIME ZONE $2) >= b.day_start - ($3::int - 1) * INTERVAL '1 day'
         GROUP BY v.user_email ORDER BY count DESC, v.user_email
         LIMIT ${USERS_LIMIT}`, [...P, days]),

      db.query(`SELECT COUNT(*)::int AS count FROM rules WHERE org_id = $1 AND enabled`, [orgId]),

      db.query(`${periods}
        SELECT COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE action = 'hard_block')::int AS hard_block
          FROM violations, b
         WHERE org_id = $1 AND (created_at AT TIME ZONE $2) >= b.day_start - ($3::int - 1) * INTERVAL '1 day'`, [...P, days]),
    ]);

    res.json({
      generated_at: new Date().toISOString(),
      timezone: tz,
      days,
      kpis: kpis.rows[0],
      series: series.rows,
      recent: recent.rows,
      by_llm_week: byLlm.rows,
      top_terms: terms.rows,
      top_users: users.rows,
      active_rules: rules.rows[0].count,
      range_totals: range.rows[0],
    });
  } catch (err) {
    console.error('[dashboard]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
