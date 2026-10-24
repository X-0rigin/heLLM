const express   = require('express');
const crypto    = require('crypto');
const bcrypt    = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const db        = require('../db');
const { requireAuth } = require('../middleware/auth');
const { sendPasswordResetEmail, sendWelcomeEmail } = require('../services/email');
const { seedOrg } = require('../services/seedOrg');
const { signToken, verifyTokenSignatureOnly } = require('../services/tokens');
const { emailProblem } = require('../services/validation');
const { logEvent } = require('../services/audit');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const router = express.Router();

// Brute-force protection: max 10 login attempts per 15 minutes per IP
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please try again later.' },
});

// Signup rate limiter: stricter than login — 5 per hour per IP
const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many signup attempts. Please try again later.' },
});

// ── POST /api/auth/signup ─────────────────────────────────────────────────────
router.post('/signup', signupLimiter, async (req, res) => {
  const { name, email, company, password } = req.body;

  // Validation
  if (!name || !email || !company || !password) {
    return res.status(400).json({ error: 'All fields are required' });
  }
  if (typeof name !== 'string' || typeof email !== 'string' ||
      typeof company !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Invalid input' });
  }
  if (name.length > 255 || company.length > 255) {
    return res.status(400).json({ error: 'Name or company too long' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }
  if (password.length > 128) {
    return res.status(400).json({ error: 'Password too long' });
  }

  const emailErr = emailProblem(email);
  if (emailErr) {
    return res.status(400).json({ error: emailErr });
  }

  const cleanEmail = email.toLowerCase().trim();

  try {
    // Check if email already exists
    const existing = await db.query('SELECT id FROM users WHERE email = $1', [cleanEmail]);
    if (existing.rows.length > 0) {
      return res.status(409).json({
        error: 'An account with this email already exists. Try logging in instead.',
      });
    }

    const hash = await bcrypt.hash(password, 10);

    // 14-day trial
    const trialEnd = new Date();
    trialEnd.setDate(trialEnd.getDate() + 14);

    // Organisation, owner user, owner membership and default policy are one
    // transaction: an org is never committed without its seed (an unseeded org
    // makes /api/policy answer with zero rules), and never without a membership.
    const { orgId, userId } = await db.withTransaction(async (client) => {
      const orgResult = await client.query(
        `INSERT INTO organisations (name, admin_email, trial_ends_at, subscription_status, plan, signup_source)
         VALUES ($1, $2, $3, 'trial', 'trial', 'website')
         RETURNING id`,
        [company.trim(), cleanEmail, trialEnd]
      );
      const orgId = orgResult.rows[0].id;

      // users.role is mirrored ('admin' is its closest value) until migration 028.
      const userResult = await client.query(
        `INSERT INTO users (email, password, name, role, status, can_access_console, password_needs_reset, activated_at, org_id)
         VALUES ($1, $2, $3, 'admin', 'active', true, false, NOW(), $4)
         RETURNING id`,
        [cleanEmail, hash, name.trim(), orgId]
      );
      const userId = userResult.rows[0].id;

      await client.query(
        `INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, 'owner')`,
        [userId, orgId]
      );

      await seedOrg(orgId, { orgName: company.trim(), client });
      return { orgId, userId };
    });

    // Send welcome email (non-blocking)
    try {
      await sendWelcomeEmail({ email: cleanEmail, name: name.trim(), company: company.trim() });
    } catch (emailErr) {
      console.error('[auth] Welcome email failed:', emailErr.message);
    }

    const token = signToken({ userId, email: cleanEmail, orgId, role: 'owner', canAccessConsole: true });

    res.status(201).json({
      success: true,
      token,
      user: {
        id: userId,
        email: cleanEmail,
        name: name.trim(),
        role: 'owner',
        company: company.trim(),
        can_access_console: true,
        trial_ends_at: trialEnd,
      },
    });
  } catch (err) {
    console.error('[auth] Signup error:', err.message);
    res.status(500).json({ error: 'Failed to create account. Please try again.' });
  }
});

// POST /api/auth/login
router.post('/login', loginLimiter, async (req, res) => {
  console.log('[auth] Login attempt:', req.body?.email);

  const { email, password, source, device_id } = req.body;

  if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'email and password are required' });
  }

  // ── Optional claim step (docs/SCHEMA-MAPPING.md §3.2 flow 2) ────────────────
  // The extension sends its device_id plus `Authorization: Bearer <current token>`
  // as proof that it holds the device. Checked before the password so a request
  // that cannot possibly claim is rejected without touching credentials.
  let claim = null;
  if (device_id !== undefined) {
    if (typeof device_id !== 'string' || !UUID_RE.test(device_id)) {
      return res.status(400).json({ error: 'device_id must be a UUID', code: 'invalid_device_id' });
    }
    const header = req.headers.authorization || '';
    let proof = null;
    if (header.startsWith('Bearer ')) {
      try { proof = verifyTokenSignatureOnly(header.slice(7)); } catch { proof = null; }
    }
    const proofSub = proof ? Number(proof.sub ?? proof.id) : NaN;
    if (!Number.isInteger(proofSub)) {
      return res.status(400).json({
        error: 'The current device token is required to claim a device',
        code: 'device_token_required',
      });
    }
    claim = { deviceId: device_id, proofSub };
  }

  // Basic length guard — real emails/passwords won't exceed these
  if (email.length > 254 || password.length > 128) {
    return res.status(400).json({ error: 'Invalid credentials' });
  }

  try {
    const { rows } = await db.query(
      `SELECT u.*, m.role AS membership_role
         FROM users u
         LEFT JOIN memberships m ON m.user_id = u.id AND m.org_id = u.org_id
        WHERE u.email = $1`,
      [email.toLowerCase().trim()]
    );
    const user = rows[0];

    // Device identities have no password and can never log in this way; they are
    // rejected before bcrypt, along the same constant-time path as an unknown email.
    const canUsePassword = !!(user && user.auth_kind !== 'device' && user.password);

    // Always run bcrypt compare to prevent timing attacks (even if user not found)
    const dummyHash = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';
    const valid = canUsePassword
      ? await bcrypt.compare(password, user.password)
      : await bcrypt.compare(password, dummyHash).then(() => false);

    if (!canUsePassword || !valid) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Soft-deleted users must not be able to mint a token at all; requireAuth is
    // the backstop for tokens issued before deactivation.
    if (user.status && user.status !== 'active') {
      return res.status(403).json({ error: 'This account is inactive', code: 'user_inactive' });
    }

    // Block console access for non-privileged users
    if (source === 'console' && !user.can_access_console) {
      return res.status(403).json({
        error: 'This account is extension-only',
        message: 'Please use the heLLM Guard extension. Contact your administrator if you need Console access.',
      });
    }

    // last_login_at and the device claim commit together.
    const outcome = await db.withTransaction(async (client) => {
      await client.query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]);
      if (!claim) return { did: null };

      const { rows: [d] } = await client.query(
        `SELECT d.id, d.user_id, d.revoked_at, holder.auth_kind AS holder_kind
           FROM devices d
           JOIN users holder ON holder.id = d.user_id
          WHERE d.device_id = $1
          FOR UPDATE OF d`,
        [claim.deviceId]
      );
      if (!d) {
        return { error: { status: 404, code: 'device_not_found', message: 'Unknown device' } };
      }
      if (d.revoked_at) {
        return { error: { status: 403, code: 'device_revoked', message: 'This device has been revoked' } };
      }
      // Proof of possession: the presented token must belong to the identity the
      // device is currently attributed to.
      if (d.user_id !== claim.proofSub) {
        return { error: { status: 403, code: 'device_not_held', message: 'The presented token does not hold this device' } };
      }
      // Already attributed to a different password user: never re-point. The
      // extension rotates its device_id and registers afresh.
      if (d.holder_kind === 'password' && d.user_id !== user.id) {
        return { did: null, claimed: false, rotate: true };
      }
      await client.query('UPDATE devices SET user_id = $1, last_seen_at = NOW() WHERE id = $2', [user.id, d.id]);
      if (d.holder_kind === 'device') {
        // The anonymous identity is unreachable from now on (register answers
        // login_required for this device); mark it inactive so it stops counting
        // as an active member and the cleanup job can reclaim its workspace.
        await client.query(`UPDATE users SET status = 'inactive' WHERE id = $1 AND auth_kind = 'device'`, [d.user_id]);
      }
      if (d.user_id !== user.id) {
        await logEvent({
          client, req,
          orgId: user.org_id, userId: user.id,
          eventType: 'device.claimed', resourceType: 'device', resourceId: d.id,
          details: { device_row_id: d.id, from_user_id: d.user_id },
        });
      }
      return { did: d.id, claimed: true, rotate: false };
    });

    if (outcome.error) {
      return res.status(outcome.error.status).json({ error: outcome.error.message, code: outcome.error.code });
    }

    const token = signToken({
      userId:           user.id,
      email:            user.email,
      orgId:            user.org_id ?? null,
      role:             user.membership_role ?? user.role,   // users.role fallback until 028
      canAccessConsole: !!user.can_access_console,
      deviceRowId:      outcome.did,
    });

    const response = { token };
    if (claim) response.device = { claimed: !!outcome.claimed, rotate_device_id: !!outcome.rotate };
    res.json(response);
  } catch (err) {
    console.error('[auth] Login error:', err.message);
    console.error('[auth] Stack:', err.stack);
    res.status(500).json({ error: 'Internal server error', detail: err.message });
  }
});

// ── GET /api/auth/me ───────────────────────────────────────────────────────────
router.get('/me', requireAuth, async (req, res) => {
  console.log('[auth] /me request for user:', req.user?.id);
  try {
    const [userRes, settingsRes] = await Promise.all([
      db.query(
        `SELECT u.id, u.email, u.name, COALESCE(m.role, u.role) AS role, u.status, u.created_at,
                u.password_needs_reset, u.can_access_console, u.org_id,
                o.name AS org_name_from_org, o.trial_ends_at,
                o.subscription_status, o.plan
         FROM users u
         LEFT JOIN organisations o ON o.id = u.org_id
         LEFT JOIN memberships   m ON m.user_id = u.id AND m.org_id = u.org_id
         WHERE u.id = $1`,
        [req.user.id]
      ),
      db.query('SELECT org_name FROM settings WHERE org_id = $1', [req.user.org_id]),
    ]);
    if (!userRes.rows.length) return res.status(404).json({ error: 'User not found' });
    const row = userRes.rows[0];

    // Prefer org name from organisations table, fall back to settings
    const orgName = row.org_name_from_org || settingsRes.rows[0]?.org_name || null;

    const user = {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
      status: row.status,
      created_at: row.created_at,
      password_needs_reset: row.password_needs_reset,
      can_access_console: row.can_access_console,
      org_name: orgName,
      trial_ends_at: row.trial_ends_at || null,
      subscription_status: row.subscription_status || null,
      plan: row.plan || null,
    };

    res.json({ user });
  } catch (err) {
    console.error('[auth] /me error:', err.message);
    console.error('[auth] Stack:', err.stack);
    res.status(500).json({ error: 'Internal server error', detail: err.message });
  }
});

// ── PATCH /api/auth/me ─────────────────────────────────────────────────────────
router.patch('/me', requireAuth, async (req, res) => {
  const { name, current_password, new_password } = req.body;
  const fields = [], values = [];
  let i = 1;

  if (name !== undefined) {
    fields.push(`name = $${i++}`);
    values.push(name ? name.trim() : null);
  }

  if (new_password) {
    if (req.user.auth_kind === 'device') {
      return res.status(400).json({ error: 'A device identity has no password' });
    }
    if (!current_password) return res.status(400).json({ error: 'current_password is required to set a new password' });
    if (typeof new_password !== 'string' || new_password.length < 6) {
      return res.status(400).json({ error: 'new_password must be at least 6 characters' });
    }
    try {
      const { rows } = await db.query('SELECT password FROM users WHERE id = $1', [req.user.id]);
      const valid = await bcrypt.compare(current_password, rows[0]?.password ?? '');
      // 400, not 401: the session is valid, the form field is wrong. Clients sign the
      // user out on 401/403 (extension 2.2.0), so this must not look like an auth failure.
      if (!valid) return res.status(400).json({ error: 'Current password is incorrect' });
    } catch (err) {
      return res.status(500).json({ error: 'Internal server error' });
    }
    const hashed = await bcrypt.hash(new_password, 10);
    fields.push(`password = $${i++}`);
    values.push(hashed);
    fields.push(`password_needs_reset = $${i++}`);
    values.push(false);
  }

  if (!fields.length) return res.status(400).json({ error: 'Nothing to update' });
  values.push(req.user.id);

  try {
    const { rows } = await db.query(
      `UPDATE users SET ${fields.join(', ')} WHERE id = $${i}
       RETURNING id, email, name, role, status, created_at`,
      values
    );
    res.json({ user: rows[0] });
  } catch (err) {
    console.error('[auth]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── POST /api/auth/forgot-password ────────────────────────────────────────────
router.post('/forgot-password', loginLimiter, async (req, res) => {
  const { email } = req.body;
  if (!email || typeof email !== 'string') {
    return res.status(400).json({ error: 'email is required' });
  }

  // Always return the same message to prevent email enumeration
  const okMsg = { message: 'If that email exists, a reset link has been sent.' };

  try {
    const { rows } = await db.query(
      'SELECT id, name, email FROM users WHERE email = $1',
      [email.toLowerCase().trim()]
    );
    if (!rows.length) return res.json(okMsg);

    const user = rows[0];
    const token = crypto.randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await db.query(
      'UPDATE users SET password_reset_token = $1, password_reset_expires = $2 WHERE id = $3',
      [token, expires, user.id]
    );

    try {
      await sendPasswordResetEmail({ email: user.email, name: user.name, resetToken: token });
      console.log('[auth] Reset email sent to:', user.email);
    } catch (emailErr) {
      console.error('[auth] Reset email failed:', emailErr.message);
    }

    res.json(okMsg);
  } catch (err) {
    console.error('[auth] forgot-password error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── POST /api/auth/reset-password ─────────────────────────────────────────────
router.post('/reset-password', async (req, res) => {
  const { token, newPassword } = req.body;

  if (!token || !newPassword) {
    return res.status(400).json({ error: 'Token and new password are required' });
  }
  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }

  try {
    const { rows } = await db.query(
      'SELECT id FROM users WHERE password_reset_token = $1 AND password_reset_expires > NOW()',
      [token]
    );
    if (!rows.length) {
      return res.status(400).json({ error: 'Invalid or expired reset token' });
    }

    const hash = await bcrypt.hash(newPassword, 10);
    await db.query(
      `UPDATE users
       SET password = $1, password_reset_token = NULL, password_reset_expires = NULL, password_needs_reset = false
       WHERE id = $2`,
      [hash, rows[0].id]
    );

    res.json({ success: true, message: 'Password updated successfully' });
  } catch (err) {
    console.error('[auth] reset-password error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
