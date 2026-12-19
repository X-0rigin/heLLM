// Owner-only views across every organisation, for the people who run heLLM.
//
// /stats: how many real browsers installed and run heLLM Guard. The extension
// registers itself with the API on install and update (devices) and fetches
// policy every minute while running (users.extension_seen_at), so these are
// actual installs, unlike store install counts. Aggregates only.
//
// /signups: one row per team workspace with its account owner's name and
// email, the customer contact heLLM needs to run the service. Other members'
// details, violations and prompts never leave these routes.
//
// /contact-messages: what visitors sent through the hellm.io contact form,
// with a handled flag so owners can work through them.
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

const SIGNUPS_LIMIT = 200;

router.get('/signups', requireAuth, requireOwner, async (req, res) => {
  try {
    // The account owner is the workspace's earliest owner membership, falling
    // back to its earliest admin for workspaces created before memberships.
    const { rows } = await db.query(`
      SELECT o.id, o.name, o.created_at,
             owner.name  AS owner_name,
             owner.email AS owner_email,
             (SELECT count(*) FROM users u WHERE u.org_id = o.id AND u.auth_kind = 'password')::int AS members,
             (SELECT count(*) FROM users u WHERE u.org_id = o.id
                AND u.extension_seen_at > NOW() - INTERVAL '30 days')::int                       AS active_browsers_30d
        FROM organisations o
        LEFT JOIN LATERAL (
          SELECT u.name, u.email
            FROM users u
            LEFT JOIN memberships m ON m.user_id = u.id AND m.org_id = o.id
           WHERE u.org_id = o.id AND u.auth_kind = 'password' AND (m.role = 'owner' OR u.role = 'admin')
           ORDER BY (m.role = 'owner') DESC NULLS LAST, u.created_at, u.id
           LIMIT 1
        ) owner ON true
       WHERE o.kind = 'team'
       ORDER BY o.created_at DESC
       LIMIT $1`, [SIGNUPS_LIMIT]);
    res.json({ signups: rows, limit: SIGNUPS_LIMIT });
  } catch (err) {
    console.error('[owner] signups error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

const MESSAGES_LIMIT = 200;

router.get('/contact-messages', requireAuth, requireOwner, async (req, res) => {
  try {
    const [list, open] = await Promise.all([
      db.query(`
        SELECT id, created_at, name, email, company, topic, message, handled_at
          FROM contact_messages
         ORDER BY created_at DESC
         LIMIT $1`, [MESSAGES_LIMIT]),
      db.query(`SELECT count(*)::int AS count FROM contact_messages WHERE handled_at IS NULL`),
    ]);
    res.json({ messages: list.rows, open: open.rows[0].count, limit: MESSAGES_LIMIT });
  } catch (err) {
    console.error('[owner] contact messages error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Body: { handled: boolean }. Marks a message handled (or open again).
router.patch('/contact-messages/:id', requireAuth, requireOwner, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid id', code: 'validation_failed' });
  if (typeof req.body?.handled !== 'boolean') {
    return res.status(400).json({ error: 'handled must be true or false', code: 'validation_failed' });
  }
  try {
    const { rows } = await db.query(
      `UPDATE contact_messages
          SET handled_at = CASE WHEN $2 THEN NOW() ELSE NULL END,
              handled_by = CASE WHEN $2 THEN $3::int ELSE NULL END
        WHERE id = $1
        RETURNING id, handled_at`,
      [id, req.body.handled, req.user.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found', code: 'not_found' });
    res.json(rows[0]);
  } catch (err) {
    console.error('[owner] contact message update error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
