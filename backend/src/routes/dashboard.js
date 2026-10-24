const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// GET /api/dashboard — aggregated stats for the admin UI
router.get('/', requireAuth, requireRole('admin'), async (req, res) => {
  const orgId = req.user.org_id;
  try {
    const [
      today, yesterday, week, prevWeek, month, prevMonth,
      criticalToday, totalHardBlock, totalAll, totalRules,
      overTime, topKeywords, llmBreakdown, recent,
    ] = await Promise.all([
      // Violations today
      db.query(`SELECT COUNT(*)::int AS count FROM violations
                WHERE org_id = $1 AND created_at >= CURRENT_DATE`, [orgId]),
      // Violations yesterday (trend baseline)
      db.query(`SELECT COUNT(*)::int AS count FROM violations
                WHERE org_id = $1
                  AND created_at >= CURRENT_DATE - INTERVAL '1 day'
                  AND created_at < CURRENT_DATE`, [orgId]),
      // Violations this week
      db.query(`SELECT COUNT(*)::int AS count FROM violations
                WHERE org_id = $1 AND created_at >= date_trunc('week', NOW())`, [orgId]),
      // Violations previous week
      db.query(`SELECT COUNT(*)::int AS count FROM violations
                WHERE org_id = $1
                  AND created_at >= date_trunc('week', NOW()) - INTERVAL '7 days'
                  AND created_at < date_trunc('week', NOW())`, [orgId]),
      // Violations this month
      db.query(`SELECT COUNT(*)::int AS count FROM violations
                WHERE org_id = $1 AND created_at >= date_trunc('month', NOW())`, [orgId]),
      // Violations previous month
      db.query(`SELECT COUNT(*)::int AS count FROM violations
                WHERE org_id = $1
                  AND created_at >= date_trunc('month', NOW() - INTERVAL '1 month')
                  AND created_at < date_trunc('month', NOW())`, [orgId]),
      // Hard-block violations in the last 24 hours
      db.query(`SELECT COUNT(*)::int AS count FROM violations
                WHERE org_id = $1
                  AND action = 'hard_block'
                  AND created_at >= NOW() - INTERVAL '24 hours'`, [orgId]),
      // Total hard-block violations ever (for score calculation)
      db.query(`SELECT COUNT(*)::int AS count FROM violations
                WHERE org_id = $1 AND action = 'hard_block'`, [orgId]),
      // Total violations ever (for score calculation)
      db.query(`SELECT COUNT(*)::int AS count FROM violations WHERE org_id = $1`, [orgId]),
      // Total active rules
      db.query(`SELECT COUNT(*)::int AS count FROM rules WHERE org_id = $1`, [orgId]),
      // Violations per day (last 30 days)
      db.query(`SELECT TO_CHAR(DATE(created_at), 'MM-DD') AS date,
                       COUNT(*)::int AS count
                FROM violations
                WHERE org_id = $1
                  AND created_at >= NOW() - INTERVAL '30 days'
                GROUP BY DATE(created_at)
                ORDER BY DATE(created_at) ASC`, [orgId]),
      // Top triggered keywords with their most common action (last 30 days)
      db.query(`SELECT v.keyword, COUNT(*)::int AS count,
                  (SELECT v2.action FROM violations v2
                   WHERE v2.org_id = $1 AND v2.keyword = v.keyword
                   GROUP BY v2.action ORDER BY COUNT(*) DESC LIMIT 1) AS action
                FROM violations v
                WHERE v.org_id = $1 AND v.created_at >= NOW() - INTERVAL '30 days'
                GROUP BY v.keyword
                ORDER BY count DESC
                LIMIT 8`, [orgId]),
      // LLM breakdown (derived from URL)
      db.query(`SELECT
                  CASE
                    WHEN url LIKE '%claude.ai%'             THEN 'Claude'
                    WHEN url LIKE '%chatgpt.com%'           THEN 'ChatGPT'
                    WHEN url LIKE '%gemini.google.com%'     THEN 'Gemini'
                    WHEN url LIKE '%copilot.microsoft.com%' THEN 'Copilot'
                    WHEN url LIKE '%deepseek.com%'          THEN 'DeepSeek'
                    WHEN url LIKE '%perplexity.ai%'         THEN 'Perplexity'
                    ELSE 'Other'
                  END AS llm,
                  COUNT(*)::int AS count
                FROM violations
                WHERE org_id = $1
                GROUP BY llm
                ORDER BY count DESC`, [orgId]),
      // 5 most recent violations with rule_type
      db.query(`SELECT v.id, v.keyword, v.action, v.url, v.snippet, v.created_at, v.rule_id,
                       COALESCE(r.rule_type, 'keyword') AS rule_type, r.notify
                FROM violations v
                LEFT JOIN rules r ON v.rule_id = r.id
                WHERE v.org_id = $1
                ORDER BY v.created_at DESC
                LIMIT 5`, [orgId]),
    ]);

    res.json({
      stats: {
        today:            today.rows[0].count,
        yesterday:        yesterday.rows[0].count,
        week:             week.rows[0].count,
        prev_week:        prevWeek.rows[0].count,
        month:            month.rows[0].count,
        prev_month:       prevMonth.rows[0].count,
        critical_today:   criticalToday.rows[0].count,
        total_hard_block: totalHardBlock.rows[0].count,
        total_all:        totalAll.rows[0].count,
        total_rules:      totalRules.rows[0].count,
      },
      violations_over_time: overTime.rows,
      top_keywords:         topKeywords.rows,
      llm_breakdown:        llmBreakdown.rows,
      recent_violations:    recent.rows,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
