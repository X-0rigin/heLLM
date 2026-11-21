const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { canCarry } = require('../services/carry');

const router = express.Router();

// GET /api/policy
// Returns the caller's merged DLP policy (org → group → user rules, more specific
// overriding the same keyword) plus the org's LLM list.
//
// AUTHENTICATED. Tenant (org_id) and user identity come from the JWT — never from a
// caller-supplied email. Knowing an employee's email must not reveal an org's policy
// (the keyword list is itself sensitive: it maps exactly what the org is trying to
// stop leaking, and would be a perfect evasion guide).
//
// This response gates client-side enforcement, so it never silently degrades to an
// empty "allow-everything" policy: a missing/invalid token is a 401 (the extension
// keeps its last-known-good policy), and a user without an org is a 409 — not a
// 200 {rules:[]}.
router.get('/', requireAuth, async (req, res) => {
  const orgId  = req.user.org_id;
  const userId = req.user.id;

  if (!orgId) {
    return res.status(409).json({ error: 'Authenticated user has no organisation' });
  }

  try {
    const [llmsResult, orgRulesResult, groupsResult] = await Promise.all([
      db.query(
        `SELECT id, name, domain, status, action_on_block, redirect_to, favicon_url, color
         FROM llms WHERE org_id = $1 ORDER BY id ASC`,
        [orgId]
      ),
      db.query(
        `SELECT id, keyword, action, rule_type, label, match_mode
         FROM rules
         WHERE org_id = $1 AND enabled AND (scope = 'org' OR scope IS NULL)
         ORDER BY id ASC`,
        [orgId]
      ),
      db.query('SELECT group_id FROM user_groups WHERE user_id = $1', [userId]),
    ]);

    const groupIds = groupsResult.rows.map(r => r.group_id);

    // Group-scoped rules (only for groups that belong to this org)
    let groupRules = [];
    if (groupIds.length > 0) {
      const gRes = await db.query(
        `SELECT id, keyword, action, rule_type, label, match_mode
         FROM rules
         WHERE org_id = $1 AND enabled AND scope = 'group' AND scope_id = ANY($2::int[])`,
        [orgId, groupIds]
      );
      groupRules = gRes.rows;
    }

    // User-scoped rules
    const userRulesRes = await db.query(
      `SELECT id, keyword, action, rule_type, label, match_mode
       FROM rules
       WHERE org_id = $1 AND enabled AND scope = 'user' AND scope_id = $2`,
      [orgId, userId]
    );

    // Merge: org → group → user (more specific overrides same keyword)
    const merged = new Map();
    for (const r of orgRulesResult.rows) merged.set(r.keyword, r);
    for (const r of groupRules)         merged.set(r.keyword, r);
    for (const r of userRulesRes.rows)  merged.set(r.keyword, r);

    // Whether this identity may use Carry (transfers); the extension gates the
    // transfer flow on it. Never defaults to allowed for a team org.
    const carry = await canCarry(req.user);

    // Only the browser extension reads this route, so it doubles as the "extension
    // last seen" signal on the Users page. At most one write per user per 5
    // minutes; a failed write never affects the policy response.
    db.query(
      `UPDATE users SET extension_seen_at = NOW()
        WHERE id = $1 AND (extension_seen_at IS NULL OR extension_seen_at < NOW() - INTERVAL '5 minutes')`,
      [userId]
    ).catch((err) => console.error('[policy] presence update failed:', err.message));
    res.json({ rules: Array.from(merged.values()), llms: llmsResult.rows, carry });
  } catch (err) {
    console.error('[policy]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
