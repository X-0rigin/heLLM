// Workspace settings: organisation name, default alert address and per-action
// violation alerts (sent by services/alerts.js).
const express = require('express');
const db      = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { emailProblem } = require('../services/validation');

const router = express.Router();

// API field → settings column, for the four alert switches and their addresses.
const ALERTS = {
  hard_block: ['notify_hard_block', 'notify_hard_block_email'],
  warn:       ['notify_warn', 'notify_warn_email'],
  redact:     ['notify_redact', 'notify_redact_email'],
  silent_log: ['notify_log', 'notify_log_email'],
};

async function readSettings(orgId, q = db.query) {
  const { rows: [r] } = await q(
    `SELECT o.name AS org_name, s.notification_email, s.updated_at,
            s.notify_hard_block, s.notify_hard_block_email, s.notify_warn, s.notify_warn_email,
            s.notify_redact, s.notify_redact_email, s.notify_log, s.notify_log_email,
            u.email AS updated_by_email, u.name AS updated_by_name
       FROM organisations o
       LEFT JOIN settings s ON s.org_id = o.id
       LEFT JOIN users u ON u.id = s.updated_by
      WHERE o.id = $1`, [orgId]);
  if (!r) return null;
  const alerts = Object.fromEntries(Object.entries(ALERTS).map(([action, [on, addr]]) => [action, { enabled: !!r[on], email: r[addr] || '' }]));
  return {
    org_name: r.org_name,
    notification_email: r.notification_email || '',
    alerts,
    updated_at: r.updated_at,
    updated_by: r.updated_by_email ? { email: r.updated_by_email, name: r.updated_by_name } : null,
  };
}

// GET /api/settings
router.get('/', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const settings = await readSettings(req.user.org_id);
    if (!settings) return res.status(404).json({ error: 'Organisation not found' });
    res.json({ settings });
  } catch (err) {
    console.error('[settings]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

const optionalEmail = (v) => (v === '' ? null : emailProblem(v));

// PUT /api/settings  { org_name, notification_email, alerts: { <action>: { enabled, email } } }
// Replaces the whole form in one transaction. An enabled alert needs an
// address: its own, or the default.
router.put('/', requireAuth, requireRole('admin'), async (req, res) => {
  const b = req.body || {};
  const orgName = typeof b.org_name === 'string' ? b.org_name.trim() : '';
  if (!orgName || orgName.length > 255) return res.status(400).json({ error: 'Organisation name is required (up to 255 characters)', code: 'validation_failed', field: 'org_name' });
  const def = typeof b.notification_email === 'string' ? b.notification_email.trim().toLowerCase() : null;
  if (def === null || optionalEmail(def)) return res.status(400).json({ error: 'Default alert email is not a valid address', code: 'validation_failed', field: 'notification_email' });
  if (!b.alerts || typeof b.alerts !== 'object') return res.status(400).json({ error: 'alerts is required', code: 'validation_failed' });

  const values = {};
  for (const [action, [onCol, addrCol]] of Object.entries(ALERTS)) {
    const a = b.alerts[action];
    if (!a || typeof a.enabled !== 'boolean' || typeof a.email !== 'string') {
      return res.status(400).json({ error: `alerts.${action} needs enabled and email`, code: 'validation_failed' });
    }
    const addr = a.email.trim().toLowerCase();
    if (optionalEmail(addr)) return res.status(400).json({ error: `The ${action.replace('_', ' ')} recipient is not a valid address`, code: 'validation_failed', field: `alerts.${action}` });
    if (a.enabled && !addr && !def) {
      return res.status(400).json({ error: 'Set a default alert email, or a recipient for every alert that is on', code: 'validation_failed', field: 'notification_email' });
    }
    values[onCol] = a.enabled;
    values[addrCol] = addr;
  }

  const orgId = req.user.org_id;
  try {
    const settings = await db.withTransaction(async (c) => {
      await c.query('UPDATE organisations SET name = $1 WHERE id = $2', [orgName, orgId]);
      const cols = Object.keys(values);
      await c.query(
        `INSERT INTO settings (org_id, notification_email, ${cols.join(', ')}, updated_by, updated_at)
         VALUES ($1, $2, ${cols.map((_, i) => `$${i + 3}`).join(', ')}, $${cols.length + 3}, NOW())
         ON CONFLICT (org_id) DO UPDATE SET notification_email = EXCLUDED.notification_email,
           ${cols.map(k => `${k} = EXCLUDED.${k}`).join(', ')}, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [orgId, def, ...cols.map(k => values[k]), req.user.id]
      );
      return readSettings(orgId, c.query.bind(c));
    });
    res.json({ settings });
  } catch (err) {
    console.error('[settings]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
