// Owner-only usage figures across every organisation: how many real browsers
// installed and run heLLM Guard. The extension registers itself with the API on
// install and update (devices) and fetches policy every minute while running
// (users.extension_seen_at), so these are actual installs, unlike store
// install counts. Aggregates only: no emails, names or organisation details
// ever leave this route.
//
// Authorisation: requireOwner (services/owner.js), not requireRole. Cross-
// tenant data is deliberately readable here, and only here, by platform owners.
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { requireOwner } = require('../services/owner');

const router = express.Router();
const DAYS = 30;

router.get('/stats', requireAuth, requireOwner, async (req, res) => {
  try {
    const [totals, daily, versions] = await Promise.all([
      db.query(`
        SELECT (SELECT count(*) FROM devices)::int                                                          AS installs_total,
               (SELECT count(*) FROM devices WHERE created_at > NOW() - INTERVAL '30 days')::int            AS installs_30d,
               (SELECT count(*) FROM users WHERE extension_seen_at > NOW() - INTERVAL '1 day')::int        AS active_1d,
               (SELECT count(*) FROM users WHERE extension_seen_at > NOW() - INTERVAL '7 days')::int       AS active_7d,
               (SELECT count(*) FROM users WHERE extension_seen_at > NOW() - INTERVAL '30 days')::int      AS active_30d,
               (SELECT count(*) FROM organisations WHERE kind = 'team')::int                                AS team_workspaces,
               (SELECT count(*) FROM organisations WHERE kind = 'personal')::int                            AS personal_workspaces,
               (SELECT count(*) FROM users WHERE auth_kind = 'password')::int                               AS accounts`),
      db.query(`
        SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
               (SELECT count(*) FROM devices WHERE created_at::date = d.day)::int                           AS installs,
               (SELECT count(*) FROM organisations WHERE kind = 'team' AND created_at::date = d.day)::int   AS team_workspaces
          FROM generate_series(CURRENT_DATE - ($1::int - 1), CURRENT_DATE, INTERVAL '1 day') AS d(day)
         ORDER BY d.day`, [DAYS]),
      db.query(`
        SELECT COALESCE(d.extension_version, 'unknown') AS version, count(*)::int AS browsers
          FROM devices d JOIN users u ON u.id = d.user_id
         WHERE u.extension_seen_at > NOW() - INTERVAL '30 days'
         GROUP BY 1 ORDER BY 2 DESC, 1`),
    ]);
    res.json({ totals: totals.rows[0], daily: daily.rows, versions: versions.rows, days: DAYS });
  } catch (err) {
    console.error('[owner] stats error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
