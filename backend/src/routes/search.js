const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// ── GET /api/search?q=... ──────────────────────────────────────────────────────
// Multi-token search across users, violations, and rules — scoped to caller's org.
// Each result is scored by the number of query tokens that match.
router.get('/', requireAuth, requireRole('admin'), async (req, res) => {
  const raw = (req.query.q || '').trim().slice(0, 200);
  if (!raw) return res.json({ users: [], violations: [], rules: [], query: '' });

  const tokens   = raw.split(/\s+/).filter(Boolean).slice(0, 6);
  const patterns = tokens.map(t => `%${t.replace(/[%_]/g, '\\$&')}%`);
  const orgId    = req.user.org_id;

  try {
    const [usersRes, violationsRes, rulesRes] = await Promise.all([

      // Users — match name or email (within caller's org)
      db.query(`
        SELECT
          u.id, u.name, u.email, COALESCE(m.role, u.role) AS role, u.status, u.created_at,
          (SELECT COUNT(*)::int FROM unnest($1::text[]) p
           WHERE u.name  ILIKE p OR u.email ILIKE p) AS score
        FROM users u
        LEFT JOIN memberships m ON m.user_id = u.id AND m.org_id = u.org_id
        WHERE u.org_id = $2
          AND (u.name ILIKE ANY($1::text[]) OR u.email ILIKE ANY($1::text[]))
        ORDER BY score DESC, name ASC
        LIMIT 8
      `, [patterns, orgId]),

      // Violations — match keyword or snippet (within caller's org)
      db.query(`
        SELECT
          v.id, v.keyword, v.action, v.status, v.url, v.snippet,
          v.created_at, v.user_email, v.user_name,
          COALESCE(r.rule_type, 'keyword') AS rule_type,
          (SELECT COUNT(*)::int FROM unnest($1::text[]) p
           WHERE v.keyword ILIKE p OR v.snippet ILIKE p) AS score
        FROM violations v
        LEFT JOIN rules r ON r.id = v.rule_id
        WHERE v.org_id = $2
          AND (v.keyword ILIKE ANY($1::text[]) OR v.snippet ILIKE ANY($1::text[]))
        ORDER BY score DESC, v.created_at DESC
        LIMIT 8
      `, [patterns, orgId]),

      // Rules — match keyword, label, or note (within caller's org)
      db.query(`
        SELECT
          id, keyword, action, rule_type, note, label,
          (SELECT COUNT(*)::int FROM unnest($1::text[]) p
           WHERE keyword ILIKE p OR note ILIKE p OR label ILIKE p) AS score
        FROM rules
        WHERE org_id = $2
          AND (keyword ILIKE ANY($1::text[]) OR note ILIKE ANY($1::text[]) OR label ILIKE ANY($1::text[]))
        ORDER BY score DESC, keyword ASC
        LIMIT 8
      `, [patterns, orgId]),

    ]);

    res.json({
      query:      raw,
      users:      usersRes.rows,
      violations: violationsRes.rows,
      rules:      rulesRes.rows,
    });
  } catch (err) {
    console.error('[search]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
