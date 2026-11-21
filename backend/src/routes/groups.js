const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// ── GET /api/groups ────────────────────────────────────────────────────────────
router.get('/', requireAuth, requireRole('admin'), async (req, res) => {
  const orgId = req.user.org_id;
  try {
    const { rows } = await db.query(`
      SELECT g.*, COUNT(ug.user_id)::int AS member_count
      FROM groups g
      LEFT JOIN user_groups ug ON ug.group_id = g.id
      WHERE g.org_id = $1
      GROUP BY g.id
      ORDER BY g.name
    `, [orgId]);
    res.json({ groups: rows });
  } catch (err) {
    console.error('[groups]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── POST /api/groups ───────────────────────────────────────────────────────────
router.post('/', requireAuth, requireRole('admin'), async (req, res) => {
  const { name, description, color } = req.body;
  const orgId = req.user.org_id;

  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'name is required' });
  }
  if (name.length > 255) return res.status(400).json({ error: 'name too long' });

  const safeColor = typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color)
    ? color : '#6b7280';

  try {
    const { rows } = await db.query(
      `INSERT INTO groups (org_id, name, description, color)
       VALUES ($1, $2, $3, $4)
       RETURNING *, 0 AS member_count`,
      [orgId, name.trim(), description || null, safeColor]
    );
    res.status(201).json({ group: rows[0] });
  } catch (err) {
    console.error('[groups]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /api/groups/:id ────────────────────────────────────────────────────────
router.get('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid id' });
  const orgId = req.user.org_id;

  try {
    const [groupRes, membersRes] = await Promise.all([
      db.query('SELECT * FROM groups WHERE id = $1 AND org_id = $2', [id, orgId]),
      db.query(`
        SELECT
          u.id, u.email, u.name, COALESCE(m.role, u.role) AS role, u.status, u.created_at,
          COUNT(v.id)::int  AS violation_count,
          MAX(v.created_at) AS last_violation_at
        FROM users u
        JOIN user_groups ug ON ug.user_id = u.id AND ug.group_id = $1
        LEFT JOIN memberships m ON m.user_id = u.id AND m.org_id = u.org_id
        LEFT JOIN violations v ON v.user_email = u.email AND v.org_id = $2
        WHERE u.org_id = $2
        GROUP BY u.id, m.role
        ORDER BY u.name
      `, [id, orgId]),
    ]);

    if (!groupRes.rows.length) return res.status(404).json({ error: 'Group not found' });

    res.json({ group: { ...groupRes.rows[0], members: membersRes.rows } });
  } catch (err) {
    console.error('[groups]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── PATCH /api/groups/:id ──────────────────────────────────────────────────────
router.patch('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid id' });
  const orgId = req.user.org_id;

  const fields = [];
  const values = [];
  let i = 1;

  if (req.body.name !== undefined) {
    if (typeof req.body.name !== 'string' || !req.body.name.trim()) {
      return res.status(400).json({ error: 'name must be a non-empty string' });
    }
    fields.push(`name = $${i++}`);
    values.push(req.body.name.trim());
  }
  if (req.body.description !== undefined) {
    fields.push(`description = $${i++}`);
    values.push(req.body.description || null);
  }
  if (req.body.color !== undefined) {
    if (!/^#[0-9a-fA-F]{6}$/.test(req.body.color)) {
      return res.status(400).json({ error: 'color must be a valid hex color (#rrggbb)' });
    }
    fields.push(`color = $${i++}`);
    values.push(req.body.color);
  }

  if (!fields.length) return res.status(400).json({ error: 'No valid fields provided' });
  values.push(id);
  values.push(orgId);

  try {
    const { rows } = await db.query(
      `UPDATE groups SET ${fields.join(', ')} WHERE id = $${i} AND org_id = $${i + 1} RETURNING *`,
      values
    );
    if (!rows.length) return res.status(404).json({ error: 'Group not found' });
    res.json({ group: rows[0] });
  } catch (err) {
    console.error('[groups]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── DELETE /api/groups/:id ─────────────────────────────────────────────────────
router.delete('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid id' });
  const orgId = req.user.org_id;

  try {
    // user_groups entries cascade automatically via FK ON DELETE CASCADE
    const { rowCount } = await db.query(
      'DELETE FROM groups WHERE id = $1 AND org_id = $2',
      [id, orgId]
    );
    if (!rowCount) return res.status(404).json({ error: 'Group not found' });
    res.json({ success: true });
  } catch (err) {
    console.error('[groups]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── POST /api/groups/:id/members  { user_id } | { user_ids } ──────────────────
// Adds one or many members in one transaction; existing members are kept.
router.post('/:id/members', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid id' });

  const raw = req.body.user_ids !== undefined ? req.body.user_ids : [Number(req.body.user_id)];
  if (!Array.isArray(raw) || !raw.length || raw.length > 1000 || !raw.every(x => Number.isInteger(x) && x > 0)) {
    return res.status(400).json({ error: 'user_id or user_ids must be valid user ids' });
  }
  const userIds = [...new Set(raw)];
  const orgId = req.user.org_id;

  try {
    const result = await db.withTransaction(async (client) => {
      const g = await client.query('SELECT 1 FROM groups WHERE id = $1 AND org_id = $2', [id, orgId]);
      if (!g.rows.length) return { status: 404, error: 'Group not found' };
      const u = await client.query('SELECT id FROM users WHERE org_id = $1 AND id = ANY($2::int[])', [orgId, userIds]);
      if (u.rows.length !== userIds.length) return { status: 404, error: 'User not found' };
      const ins = await client.query(
        `INSERT INTO user_groups (user_id, group_id) SELECT uid, $1 FROM unnest($2::int[]) AS uid
         ON CONFLICT DO NOTHING`, [id, userIds]
      );
      return { added: ins.rowCount };
    });
    if (result.error) return res.status(result.status).json({ error: result.error });
    res.status(201).json({ success: true, added: result.added });
  } catch (err) {
    console.error('[groups]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── DELETE /api/groups/:id/members/:userId ─────────────────────────────────────
router.delete('/:id/members/:userId', requireAuth, requireRole('admin'), async (req, res) => {
  const id     = Number(req.params.id);
  const userId = Number(req.params.userId);
  if (!Number.isInteger(id) || id < 1 || !Number.isInteger(userId) || userId < 1) {
    return res.status(400).json({ error: 'Invalid id' });
  }
  const orgId = req.user.org_id;

  try {
    // Verify the group belongs to caller's org before mutating user_groups
    const g = await db.query('SELECT 1 FROM groups WHERE id = $1 AND org_id = $2', [id, orgId]);
    if (!g.rows.length) return res.status(404).json({ error: 'Group not found' });

    const { rowCount } = await db.query(
      `DELETE FROM user_groups WHERE user_id = $1 AND group_id = $2`,
      [userId, id]
    );
    if (!rowCount) return res.status(404).json({ error: 'Membership not found' });
    res.json({ success: true });
  } catch (err) {
    console.error('[groups]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
