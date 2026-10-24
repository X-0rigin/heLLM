const express = require('express');
const crypto  = require('crypto');
const db      = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

function genApiKey() {
  return 'hellm_ak_' + crypto.randomBytes(24).toString('hex');
}

const DEFAULTS = {
  org_name:                'My Organisation',
  notification_email:      '',
  policy_sync_interval:    60,
  notify_hard_block:       true,
  notify_hard_block_email: '',
  notify_warn:             false,
  notify_warn_email:       '',
  notify_log:              false,
  notify_log_email:        '',
  api_key:                 null,
  updated_at:              null,
};

const VALID_FIELDS = new Set([
  'org_name', 'notification_email', 'policy_sync_interval',
  'notify_hard_block', 'notify_hard_block_email',
  'notify_warn', 'notify_warn_email',
  'notify_log', 'notify_log_email',
  'api_key',
]);

// GET /api/settings — returns settings row for caller's org.
// Lazily creates the row + an api_key on first access if neither exists.
router.get('/', requireAuth, requireRole('admin'), async (req, res) => {
  const orgId = req.user.org_id;
  try {
    const { rows } = await db.query('SELECT * FROM settings WHERE org_id = $1', [orgId]);
    let settings = rows[0];

    if (!settings) {
      // No settings row yet for this org — create one with a fresh api_key
      const newKey = genApiKey();
      const { rows: created } = await db.query(
        `INSERT INTO settings (org_id, api_key, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (org_id) DO UPDATE SET api_key = EXCLUDED.api_key, updated_at = NOW()
         RETURNING *`,
        [orgId, newKey]
      );
      settings = created[0];
    } else if (!settings.api_key) {
      // Row exists but api_key missing — backfill it
      const newKey = genApiKey();
      const { rows: updated } = await db.query(
        `UPDATE settings SET api_key = $1, updated_at = NOW() WHERE org_id = $2 RETURNING *`,
        [newKey, orgId]
      );
      settings = updated[0];
    }

    res.json({ settings: settings ?? { ...DEFAULTS, org_id: orgId } });
  } catch (err) {
    console.error('[settings]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/settings — upsert settings for caller's org
router.patch('/', requireAuth, requireRole('admin'), async (req, res) => {
  const orgId = req.user.org_id;

  const updates = {};
  for (const key of Object.keys(req.body)) {
    if (VALID_FIELDS.has(key)) updates[key] = req.body[key];
  }

  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ error: 'No valid fields provided' });
  }

  if (updates.api_key !== undefined) {
    if (typeof updates.api_key !== 'string' || updates.api_key.length < 8) {
      return res.status(400).json({ error: 'Invalid api_key' });
    }
  }

  // Build INSERT … ON CONFLICT (org_id) DO UPDATE so we don't need a separate
  // existence check. Keys form the column list; placeholders shift by 1 to
  // leave $1 for org_id.
  const keys      = Object.keys(updates);
  const insertCols   = ['org_id', ...keys, 'updated_at'].join(', ');
  const insertVals   = ['$1', ...keys.map((_, j) => `$${j + 2}`), 'NOW()'].join(', ');
  const updateClause = [...keys.map((k, j) => `${k} = $${j + 2}`), 'updated_at = NOW()'].join(', ');
  const params       = [orgId, ...keys.map(k => updates[k])];

  try {
    const { rows } = await db.query(
      `INSERT INTO settings (${insertCols})
       VALUES (${insertVals})
       ON CONFLICT (org_id) DO UPDATE SET ${updateClause}
       RETURNING *`,
      params
    );
    res.json({ settings: rows[0] });
  } catch (err) {
    console.error('[settings]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
