// Managed-enrolment keys. Admin only; every write is audited. key_hash never
// leaves the server and the plaintext is returned once, by POST.
const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { generateKey, hashKey } = require('../services/enrolmentKeys');
const { logEvent } = require('../services/audit');

const router = express.Router();
const MAX_LABEL = 100;

router.get('/', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT k.id, k.label, k.created_at, k.revoked_at, u.email AS created_by_email
         FROM org_enrolment_keys k
         LEFT JOIN users u ON u.id = k.created_by
        WHERE k.org_id = $1
        ORDER BY k.created_at DESC, k.id DESC`,
      [req.user.org_id]
    );
    res.json({ keys: rows });
  } catch (err) {
    console.error('[enrolment-keys] list failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/', requireAuth, requireRole('admin'), async (req, res) => {
  const label = req.body?.label ?? null;
  if (label !== null && (typeof label !== 'string' || label.length > MAX_LABEL)) {
    return res.status(400).json({ error: `label must be a string of at most ${MAX_LABEL} characters`, code: 'validation_failed' });
  }
  const orgId = req.user.org_id;
  const plaintext = generateKey();
  try {
    const row = await db.withTransaction(async (client) => {
      const { rows: [k] } = await client.query(
        `INSERT INTO org_enrolment_keys (org_id, key_hash, label, created_by)
         VALUES ($1, $2, $3, $4)
         RETURNING id, label, created_at, revoked_at`,
        [orgId, hashKey(plaintext), label ? label.trim() : null, req.user.id]
      );
      await logEvent({
        client, req, orgId, userId: req.user.id,
        eventType: 'enrolment_key.created', resourceType: 'enrolment_key', resourceId: k.id,
        details: { label: k.label },
      });
      return k;
    });
    res.status(201).json({ key: row, plaintext });
  } catch (err) {
    console.error('[enrolment-keys] create failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.delete('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid id' });
  const orgId = req.user.org_id;
  try {
    const found = await db.withTransaction(async (client) => {
      const { rowCount } = await client.query(
        `UPDATE org_enrolment_keys SET revoked_at = NOW()
          WHERE id = $1 AND org_id = $2 AND revoked_at IS NULL`,
        [id, orgId]
      );
      if (!rowCount) return false;
      await logEvent({
        client, req, orgId, userId: req.user.id,
        eventType: 'enrolment_key.revoked', resourceType: 'enrolment_key', resourceId: id,
      });
      return true;
    });
    if (!found) return res.status(404).json({ error: 'Key not found', code: 'enrolment_key_not_found' });
    res.json({ success: true });
  } catch (err) {
    console.error('[enrolment-keys] revoke failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
