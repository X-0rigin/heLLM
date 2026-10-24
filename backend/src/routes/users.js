const express = require('express');
const bcrypt  = require('bcryptjs');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { sendInviteEmail } = require('../services/email');
const { emailProblem } = require('../services/validation');

const router = express.Router();

function avatarInitials(name) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0][0].toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// ── GET /api/users?search=&role=&group=&status= ────────────────────────────────
router.get('/', requireAuth, requireRole('admin'), async (req, res) => {
  const { search, role, group, status } = req.query;
  const orgId = req.user.org_id;

  const conditions = ['u.org_id = $1'];
  const values = [orgId];
  let i = 2;

  if (search) {
    conditions.push(`(u.email ILIKE $${i} OR u.name ILIKE $${i})`);
    values.push(`%${search}%`);
    i++;
  }
  if (role && ['owner', 'admin', 'manager', 'employee'].includes(role)) {
    conditions.push(`COALESCE(m.role, u.role) = $${i++}`);
    values.push(role);
  }
  if (status && ['active', 'inactive', 'suspended'].includes(status)) {
    conditions.push(`u.status = $${i++}`);
    values.push(status);
  }
  if (group) {
    const gid = Number(group);
    if (Number.isInteger(gid) && gid > 0) {
      conditions.push(`u.id IN (SELECT user_id FROM user_groups WHERE group_id = $${i++})`);
      values.push(gid);
    }
  }

  const where = `WHERE ${conditions.join(' AND ')}`;

  try {
    const [dataRes, countRes] = await Promise.all([
      db.query(`
        SELECT
          u.id, u.email, u.name, COALESCE(m.role, u.role) AS role, u.status, u.created_at,
          COALESCE(
            array_agg(g.name ORDER BY g.name) FILTER (WHERE g.name IS NOT NULL),
            '{}'
          ) AS groups,
          COUNT(v.id)::int  AS violation_count,
          MAX(v.created_at) AS last_violation_at
        FROM users u
        LEFT JOIN memberships m ON m.user_id = u.id AND m.org_id = u.org_id
        LEFT JOIN user_groups ug ON ug.user_id = u.id
        LEFT JOIN groups g ON g.id = ug.group_id AND g.org_id = $1
        LEFT JOIN violations v ON v.user_email = u.email AND v.org_id = $1
        ${where}
        GROUP BY u.id, m.role
        ORDER BY u.created_at DESC
      `, values),
      db.query(`SELECT COUNT(*)::int AS count FROM users u
                LEFT JOIN memberships m ON m.user_id = u.id AND m.org_id = u.org_id ${where}`, values),
    ]);
    res.json({ users: dataRes.rows, total: countRes.rows[0].count });
  } catch (err) {
    console.error('[users]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Temp password generator ───────────────────────────────────────────────────
function generateTempPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let password = '';
  for (let i = 0; i < 12; i++) {
    password += chars[Math.floor(Math.random() * chars.length)];
  }
  return password;
}

// ── POST /api/users ────────────────────────────────────────────────────────────
router.post('/', requireAuth, requireRole('admin'), async (req, res) => {
  const { email, name, role, status } = req.body;
  const orgId = req.user.org_id;

  if (!email || typeof email !== 'string') {
    return res.status(400).json({ error: 'email is required' });
  }
  const emailErr = emailProblem(email);
  if (emailErr) {
    return res.status(400).json({ error: emailErr });
  }

  const validRoles = ['admin', 'manager', 'employee'];
  const validStatuses = ['active', 'inactive'];
  const safeRole   = validRoles.includes(role) ? role : 'employee';
  const safeStatus = validStatuses.includes(status) ? status : 'active';
  const initials   = avatarInitials(name);

  const tempPassword = generateTempPassword();

  try {
    const hash = await bcrypt.hash(tempPassword, 10);
    const canConsole = safeRole === 'admin';
    // User and membership are created together; users.role is mirrored until 028.
    const rows = await db.withTransaction(async (client) => {
      const ins = await client.query(
        `INSERT INTO users (email, password, name, role, status, password_needs_reset, can_access_console, org_id)
         VALUES ($1, $2, $3, $4, $5, true, $6, $7)
         RETURNING id, email, name, role, status, created_at`,
        [email.toLowerCase().trim(), hash, name || null, safeRole, safeStatus, canConsole, orgId]
      );
      await client.query(
        `INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, $3)`,
        [ins.rows[0].id, orgId, safeRole]
      );
      return ins.rows;
    });

    // Send invite email (non-blocking — don't fail user creation if email fails)
    let emailSent = false;
    try {
      const settingsRes = await db.query('SELECT org_name FROM settings WHERE org_id = $1', [orgId]);
      const orgName = settingsRes.rows[0]?.org_name || null;
      await sendInviteEmail({ email: rows[0].email, name: name || null, tempPassword, orgName });
      emailSent = true;
      console.log('[users] Invite email sent to:', rows[0].email);
    } catch (emailErr) {
      console.error('[users] Email send failed:', emailErr.message);
    }

    res.status(201).json({
      user: { ...rows[0], avatar_initials: initials, groups: [] },
      tempPassword,
      emailSent,
      message: emailSent
        ? `User created. Invite email sent to ${rows[0].email}.`
        : 'User created successfully. Share these credentials with the employee.',
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A user with that email already exists' });
    }
    console.error('[users]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /api/users/:id ─────────────────────────────────────────────────────────
router.get('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid id' });
  const orgId = req.user.org_id;

  try {
    const [userRes, groupsRes, violationRes] = await Promise.all([
      db.query(
        `SELECT u.id, u.email, u.name, COALESCE(m.role, u.role) AS role, u.status, u.created_at
           FROM users u
           LEFT JOIN memberships m ON m.user_id = u.id AND m.org_id = u.org_id
          WHERE u.id = $1 AND u.org_id = $2`,
        [id, orgId]
      ),
      db.query(`
        SELECT g.id, g.name, g.color
        FROM groups g
        JOIN user_groups ug ON ug.group_id = g.id
        WHERE ug.user_id = $1 AND g.org_id = $2
        ORDER BY g.name
      `, [id, orgId]),
      db.query(`
        SELECT
          COUNT(*)::int AS violation_count,
          MAX(created_at) AS last_violation_at
        FROM violations
        WHERE org_id = $2
          AND user_email = (SELECT email FROM users WHERE id = $1 AND org_id = $2)
      `, [id, orgId]),
    ]);

    if (!userRes.rows.length) return res.status(404).json({ error: 'User not found' });

    const user = userRes.rows[0];
    const vStats = violationRes.rows[0];

    res.json({
      user: {
        ...user,
        avatar_initials: avatarInitials(user.name),
        groups: groupsRes.rows,
        violation_count: vStats.violation_count,
        last_violation_at: vStats.last_violation_at,
      },
    });
  } catch (err) {
    console.error('[users]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── PATCH /api/users/:id ───────────────────────────────────────────────────────
router.patch('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid id' });
  const orgId = req.user.org_id;

  const allowed = { name: 'string', role: 'string', status: 'string' };
  const validRoles    = ['admin', 'manager', 'employee'];
  const validStatuses = ['active', 'inactive'];

  const fields = [];
  const values = [];
  let i = 1;

  for (const [key, type] of Object.entries(allowed)) {
    if (req.body[key] === undefined) continue;
    if (typeof req.body[key] !== type) return res.status(400).json({ error: `Invalid ${key}` });
    if (key === 'role'   && !validRoles.includes(req.body[key]))    return res.status(400).json({ error: 'Invalid role' });
    if (key === 'status' && !validStatuses.includes(req.body[key])) return res.status(400).json({ error: 'Invalid status' });
    fields.push(`${key} = $${i++}`);
    values.push(req.body[key]);
  }

  if (!fields.length) return res.status(400).json({ error: 'No valid fields provided' });
  values.push(id);
  values.push(orgId);

  try {
    const rows = await db.withTransaction(async (client) => {
      // The owner cannot be demoted or deactivated here: no route can grant
      // `owner` back, so the org would be left ownerless. Ownership transfer is a
      // separate, future action.
      if (req.body.role !== undefined || req.body.status !== undefined) {
        const { rows: [m] } = await client.query(
          `SELECT role FROM memberships WHERE user_id = $1 AND org_id = $2 FOR UPDATE`, [id, orgId]
        );
        if (m && m.role === 'owner') return { ownerProtected: true };
      }
      const upd = await client.query(
        `UPDATE users SET ${fields.join(', ')} WHERE id = $${i} AND org_id = $${i + 1}
         RETURNING id, email, name, role, status, created_at`,
        values
      );
      if (upd.rows.length && req.body.role !== undefined) {
        // memberships is the source of truth for roles; users.role is the mirror.
        await client.query(
          `INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, $3)
           ON CONFLICT (user_id, org_id) DO UPDATE SET role = EXCLUDED.role`,
          [id, orgId, req.body.role]
        );
      }
      return upd.rows;
    });
    if (rows.ownerProtected) {
      return res.status(409).json({ error: 'The organisation owner cannot be changed through this route', code: 'owner_protected' });
    }
    if (!rows.length) return res.status(404).json({ error: 'User not found' });
    res.json({ user: { ...rows[0], avatar_initials: avatarInitials(rows[0].name) } });
  } catch (err) {
    console.error('[users]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── POST /api/users/:id/resend-invite ─────────────────────────────────────────
router.post('/:id/resend-invite', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid id' });
  const orgId = req.user.org_id;

  try {
    const { rows } = await db.query(
      'SELECT id, email, name FROM users WHERE id = $1 AND org_id = $2',
      [id, orgId]
    );
    if (!rows.length) return res.status(404).json({ error: 'User not found' });

    const user = rows[0];
    const tempPassword = generateTempPassword();
    const hash = await bcrypt.hash(tempPassword, 10);

    await db.query(
      'UPDATE users SET password = $1, password_needs_reset = true WHERE id = $2 AND org_id = $3',
      [hash, user.id, orgId]
    );

    const settingsRes = await db.query('SELECT org_name FROM settings WHERE org_id = $1', [orgId]);
    const orgName = settingsRes.rows[0]?.org_name || null;

    await sendInviteEmail({ email: user.email, name: user.name, tempPassword, orgName });
    console.log('[users] Resend invite to:', user.email);

    res.json({ success: true, message: `Invite re-sent to ${user.email}` });
  } catch (err) {
    console.error('[users] resend-invite error:', err.message);
    res.status(500).json({ error: 'Failed to resend invite' });
  }
});

// ── DELETE /api/users/:id — soft delete ───────────────────────────────────────
router.delete('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid id' });
  const orgId = req.user.org_id;

  try {
    const { rows: [m] } = await db.query(
      `SELECT role FROM memberships WHERE user_id = $1 AND org_id = $2`, [id, orgId]
    );
    if (m && m.role === 'owner') {
      return res.status(409).json({ error: 'The organisation owner cannot be deactivated', code: 'owner_protected' });
    }
    const { rowCount } = await db.query(
      `UPDATE users SET status = 'inactive' WHERE id = $1 AND org_id = $2`,
      [id, orgId]
    );
    if (!rowCount) return res.status(404).json({ error: 'User not found' });
    res.json({ success: true });
  } catch (err) {
    console.error('[users]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /api/users/:id/violations ─────────────────────────────────────────────
router.get('/:id/violations', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid id' });
  const orgId = req.user.org_id;

  const page  = Math.max(1, parseInt(req.query.page)  || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
  const offset = (page - 1) * limit;

  try {
    // Resolve the user, but only if they belong to the caller's org —
    // prevents enumerating users across tenants.
    const userRes = await db.query(
      'SELECT email FROM users WHERE id = $1 AND org_id = $2',
      [id, orgId]
    );
    if (!userRes.rows.length) return res.status(404).json({ error: 'User not found' });
    const email = userRes.rows[0].email;

    const [dataRes, countRes] = await Promise.all([
      db.query(
        `SELECT * FROM violations
         WHERE user_email = $1 AND org_id = $2
         ORDER BY created_at DESC
         LIMIT $3 OFFSET $4`,
        [email, orgId, limit, offset]
      ),
      db.query(
        `SELECT COUNT(*)::int AS total FROM violations
         WHERE user_email = $1 AND org_id = $2`,
        [email, orgId]
      ),
    ]);

    res.json({
      violations: dataRes.rows,
      total: countRes.rows[0].total,
      page,
    });
  } catch (err) {
    console.error('[users]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
