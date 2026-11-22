const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { sendInviteEmail, sendAdminPasswordResetEmail } = require('../services/email');
const { logEvent } = require('../services/audit');
const { emailProblem } = require('../services/validation');
const { hashPassword, tempPassword } = require('../services/password');

const router = express.Router();

function avatarInitials(name) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0][0].toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const CREATABLE_ROLES = ['admin', 'manager', 'employee'];
const IMPORT_MAX = 500;

// ── GET /api/users?search=&role=&group=&status= ────────────────────────────────
// Everything the Users page shows per member. Groups and violation counts are
// separate subqueries so neither multiplies the other.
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
    const { rows } = await db.query(`
      SELECT u.id, u.email, u.name, COALESCE(m.role, u.role) AS role, u.status, u.created_at,
             u.extension_seen_at, u.invited_at, u.last_login_at,
             COALESCE((SELECT json_agg(json_build_object('id', g.id, 'name', g.name) ORDER BY g.name)
                         FROM user_groups ug JOIN groups g ON g.id = ug.group_id AND g.org_id = $1
                        WHERE ug.user_id = u.id), '[]'::json) AS groups,
             (SELECT COUNT(*)::int FROM violations v
               WHERE v.org_id = $1 AND v.user_email = u.email
                 AND v.created_at >= NOW() - INTERVAL '14 days') AS violations_14d
        FROM users u
        LEFT JOIN memberships m ON m.user_id = u.id AND m.org_id = u.org_id
        ${where}
       ORDER BY u.created_at DESC, u.id DESC`, values);
    res.json({ users: rows, total: rows.length });
  } catch (err) {
    console.error('[users]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Validates one new member. Returns { error } or { value }.
function readNewUser(body) {
  const email = typeof body?.email === 'string' ? body.email.toLowerCase().trim() : '';
  if (!email) return { error: 'email is required' };
  const problem = emailProblem(email);
  if (problem) return { error: problem };
  const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 255) : null;
  const role = body.role === undefined || body.role === null || body.role === '' ? 'employee' : body.role;
  if (!CREATABLE_ROLES.includes(role)) return { error: `role must be one of: ${CREATABLE_ROLES.join(', ')}` };
  return { value: { email, name, role } };
}

// Inserts the user and membership on `client`. Returns the row and the
// temporary password (shown to the admin only when no invitation is sent).
async function insertUser(client, orgId, { email, name, role }) {
  const temp = tempPassword();
  const { rows: [user] } = await client.query(
    `INSERT INTO users (email, password, name, role, status, password_needs_reset, can_access_console, org_id)
     VALUES ($1, $2, $3, $4, 'active', true, $5, $6)
     RETURNING id, email, name, role, status, created_at`,
    [email, await hashPassword(temp), name, role, role === 'admin', orgId]
  );
  // memberships is the source of truth for roles; users.role is the mirror until 028.
  await client.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, $3)`, [user.id, orgId, role]);
  return { user, temp };
}

async function orgName(orgId) {
  const { rows } = await db.query('SELECT name FROM organisations WHERE id = $1', [orgId]);
  return rows[0]?.name || null;
}

// Sends the invitation and records when it went out. Never throws.
async function invite(user, temp, orgId, name) {
  try {
    await sendInviteEmail({ email: user.email, name: user.name, tempPassword: temp, orgName: name });
    await db.query('UPDATE users SET invited_at = NOW() WHERE id = $1 AND org_id = $2', [user.id, orgId]);
    return true;
  } catch (err) {
    console.error('[users] invitation failed for', user.email, '-', err.message);
    return false;
  }
}

// Group ids must all belong to the org. Returns a de-duplicated list or null.
async function orgGroupIds(client, orgId, raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > 200 || !raw.every(x => Number.isInteger(x) && x > 0)) return null;
  const ids = [...new Set(raw)];
  if (!ids.length) return [];
  const { rows } = await client.query('SELECT id FROM groups WHERE org_id = $1 AND id = ANY($2::int[])', [orgId, ids]);
  return rows.length === ids.length ? ids : null;
}

// ── POST /api/users  { email, name?, role?, group_ids?, send_invite? } ─────────
router.post('/', requireAuth, requireRole('admin'), async (req, res) => {
  const { error, value } = readNewUser(req.body);
  if (error) return res.status(400).json({ error, code: 'validation_failed' });
  const sendInvite = req.body.send_invite !== false;
  const orgId = req.user.org_id;

  try {
    const created = await db.withTransaction(async (client) => {
      const groupIds = await orgGroupIds(client, orgId, req.body.group_ids);
      if (!groupIds) { const e = new Error('One or more groups do not belong to this organisation'); e.status = 400; throw e; }
      const out = await insertUser(client, orgId, value);
      for (const gid of groupIds) {
        await client.query('INSERT INTO user_groups (user_id, group_id) VALUES ($1, $2)', [out.user.id, gid]);
      }
      return out;
    });

    const emailSent = sendInvite ? await invite(created.user, created.temp, orgId, await orgName(orgId)) : false;
    // The temporary password leaves the server only when no email carried it.
    res.status(201).json({
      user: created.user,
      emailSent,
      ...(emailSent ? {} : { tempPassword: created.temp }),
    });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message, code: 'validation_failed' });
    if (err.code === '23505') return res.status(409).json({ error: 'A user with that email already exists', code: 'duplicate' });
    console.error('[users]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── POST /api/users/import  { users: [{ email, name?, role? }], send_invite? } ─
// All new members are created in one transaction; emails that already have an
// account are skipped and reported. Any invalid row rejects the whole import.
router.post('/import', requireAuth, requireRole('admin'), async (req, res) => {
  const list = req.body?.users;
  if (!Array.isArray(list) || list.length === 0 || list.length > IMPORT_MAX) {
    return res.status(400).json({ error: `users must be a list of 1 to ${IMPORT_MAX} rows`, code: 'validation_failed' });
  }
  const rows = [];
  const problems = [];
  const seen = new Set();
  list.forEach((raw, idx) => {
    const { error, value } = readNewUser(raw);
    if (error) problems.push({ row: idx + 1, error });
    else if (seen.has(value.email)) problems.push({ row: idx + 1, error: 'Duplicate email in this file' });
    else { seen.add(value.email); rows.push(value); }
  });
  if (problems.length) return res.status(400).json({ error: 'Some rows are invalid', code: 'validation_failed', problems });

  const sendInvite = req.body.send_invite !== false;
  const orgId = req.user.org_id;
  try {
    const { created, skipped } = await db.withTransaction(async (client) => {
      const { rows: existing } = await client.query(
        'SELECT email FROM users WHERE email = ANY($1::text[])', [rows.map(r => r.email)]
      );
      const taken = new Set(existing.map(r => r.email));
      const out = [];
      for (const r of rows) if (!taken.has(r.email)) out.push(await insertUser(client, orgId, r));
      return { created: out, skipped: [...taken] };
    });

    let invited = 0;
    const credentials = [];
    if (created.length) {
      const name = await orgName(orgId);
      for (const c of created) {
        const sent = sendInvite ? await invite(c.user, c.temp, orgId, name) : false;
        if (sent) invited++;
        else credentials.push({ email: c.user.email, tempPassword: c.temp });
      }
    }
    res.status(201).json({ created: created.map(c => c.user), skipped, invited, credentials });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'An email was taken while importing. Try again.', code: 'duplicate' });
    console.error('[users] import failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── PATCH /api/users/bulk  { ids, role? | status? } ───────────────────────────
// One transaction. The owner cannot be changed here; if any selected user is the
// owner, nothing changes and the response names them.
router.patch('/bulk', requireAuth, requireRole('admin'), async (req, res) => {
  const { ids, role, status } = req.body || {};
  if (!Array.isArray(ids) || !ids.length || ids.length > 1000 || !ids.every(x => Number.isInteger(x) && x > 0)) {
    return res.status(400).json({ error: 'ids must be a list of user ids', code: 'validation_failed' });
  }
  if ((role === undefined) === (status === undefined)) {
    return res.status(400).json({ error: 'Provide exactly one of role or status', code: 'validation_failed' });
  }
  if (role !== undefined && !CREATABLE_ROLES.includes(role)) return res.status(400).json({ error: 'Invalid role', code: 'validation_failed' });
  if (status !== undefined && !['active', 'inactive'].includes(status)) return res.status(400).json({ error: 'Invalid status', code: 'validation_failed' });
  const orgId = req.user.org_id;
  const unique = [...new Set(ids)];

  try {
    const result = await db.withTransaction(async (client) => {
      const { rows: targets } = await client.query(
        `SELECT u.id, u.email, m.role FROM users u
           LEFT JOIN memberships m ON m.user_id = u.id AND m.org_id = $1
          WHERE u.org_id = $1 AND u.id = ANY($2::int[]) FOR UPDATE OF u`, [orgId, unique]
      );
      const owners = targets.filter(t => t.role === 'owner').map(t => t.email);
      if (owners.length) return { owners };
      const found = targets.map(t => t.id);
      if (!found.length) return { updated: 0 };
      if (role !== undefined) {
        await client.query(`UPDATE users SET role = $1, can_access_console = $2 WHERE id = ANY($3::int[])`, [role, role === 'admin', found]);
        await client.query(
          `INSERT INTO memberships (user_id, org_id, role) SELECT id, $1, $2 FROM unnest($3::int[]) AS id
           ON CONFLICT (user_id, org_id) DO UPDATE SET role = EXCLUDED.role`, [orgId, role, found]);
      } else {
        await client.query(`UPDATE users SET status = $1 WHERE id = ANY($2::int[])`, [status, found]);
      }
      return { updated: found.length };
    });
    if (result.owners) {
      return res.status(409).json({ error: 'The organisation owner cannot be changed here', code: 'owner_protected', owners: result.owners });
    }
    res.json(result);
  } catch (err) {
    console.error('[users] bulk failed:', err.message);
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

  const hasGroups = req.body.group_ids !== undefined;
  if (!fields.length && !hasGroups) return res.status(400).json({ error: 'No valid fields provided' });
  // Keeps the UPDATE well-formed when only groups change.
  if (!fields.length) fields.push('id = id');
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
      if (upd.rows.length && hasGroups) {
        // Replaces the member's groups with exactly this set, in this transaction.
        const groupIds = await orgGroupIds(client, orgId, req.body.group_ids);
        if (!groupIds) { const e = new Error('One or more groups do not belong to this organisation'); e.status = 400; throw e; }
        await client.query(
          `DELETE FROM user_groups WHERE user_id = $1 AND group_id IN (SELECT id FROM groups WHERE org_id = $2)`, [id, orgId]);
        for (const gid of groupIds) await client.query('INSERT INTO user_groups (user_id, group_id) VALUES ($1, $2)', [id, gid]);
      }
      if (upd.rows.length && req.body.role !== undefined) {
        // Console access follows the role: only admins sign in to the console.
        await client.query('UPDATE users SET can_access_console = $1 WHERE id = $2', [req.body.role === 'admin', id]);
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
    if (err.status === 400) return res.status(400).json({ error: err.message, code: 'validation_failed' });
    console.error('[users]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Sets a new temporary password (CSPRNG) that must be changed at next sign-in,
// and clears any outstanding reset link. Returns the plaintext once.
async function issueTempPassword(userId, orgId, q = db.query) {
  const temp = tempPassword();
  await q(
    `UPDATE users SET password = $1, password_needs_reset = true,
            password_reset_token = NULL, password_reset_expires = NULL
      WHERE id = $2 AND org_id = $3`,
    [await hashPassword(temp), userId, orgId]
  );
  return temp;
}

// ── POST /api/users/:id/resend-invite ─────────────────────────────────────────
// Issues a new temporary password and emails it. Refused once the member has
// signed in, so a resend can never lock out someone using their account (use
// reset-password for that). If the email cannot be sent, the new password is
// returned once so the admin can share it; it is never lost.
router.post('/:id/resend-invite', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid id' });
  const orgId = req.user.org_id;

  try {
    const { rows } = await db.query(
      `SELECT id, email, name, status, last_login_at, extension_seen_at FROM users WHERE id = $1 AND org_id = $2`,
      [id, orgId]
    );
    if (!rows.length) return res.status(404).json({ error: 'User not found' });
    const user = rows[0];
    if (user.status !== 'active') return res.status(409).json({ error: 'This user is deactivated', code: 'user_inactive' });
    if (user.last_login_at || user.extension_seen_at) {
      return res.status(409).json({ error: `${user.email} has already signed in. Use Reset password instead.`, code: 'already_signed_in' });
    }

    const temp = await issueTempPassword(user.id, orgId);
    const emailSent = await invite(user, temp, orgId, await orgName(orgId));
    res.json({ email: user.email, emailSent, ...(emailSent ? {} : { tempPassword: temp }) });
  } catch (err) {
    console.error('[users] resend-invite error:', err.message);
    res.status(500).json({ error: 'Failed to resend invite' });
  }
});

// ── POST /api/users/:id/reset-password ────────────────────────────────────────
// An admin issues a new temporary password for a member who lost theirs. The
// old password stops working at once; sessions already signed in last until
// they expire. Emailed when possible, otherwise returned once to the admin.
// Only the owner can reset the owner. Audited.
router.post('/:id/reset-password', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid id' });
  const orgId = req.user.org_id;

  try {
    const { rows: [user] } = await db.query(
      `SELECT u.id, u.email, u.name, u.status, u.auth_kind, m.role
         FROM users u LEFT JOIN memberships m ON m.user_id = u.id AND m.org_id = u.org_id
        WHERE u.id = $1 AND u.org_id = $2`, [id, orgId]);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.auth_kind === 'device') return res.status(409).json({ error: 'This account has no password', code: 'no_password' });
    if (user.status !== 'active') return res.status(409).json({ error: 'This user is deactivated', code: 'user_inactive' });
    if (user.role === 'owner' && user.id !== req.user.id) {
      return res.status(409).json({ error: 'Only the owner can reset the owner\'s password', code: 'owner_protected' });
    }

    // The new password and its audit entry commit together; email goes after.
    const temp = await db.withTransaction(async (client) => {
      const t = await issueTempPassword(user.id, orgId, client.query.bind(client));
      await logEvent({ client, req, orgId, userId: req.user.id, eventType: 'user.password_reset', resourceType: 'user', resourceId: user.id, details: { email: user.email } });
      return t;
    });
    let emailSent = false;
    try {
      await sendAdminPasswordResetEmail({ email: user.email, name: user.name, tempPassword: temp, orgName: await orgName(orgId) });
      emailSent = true;
    } catch (err) {
      console.error('[users] reset email failed for', user.email, '-', err.message);
    }
    res.json({ email: user.email, emailSent, ...(emailSent ? {} : { tempPassword: temp }) });
  } catch (err) {
    console.error('[users] reset-password error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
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
