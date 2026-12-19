const express   = require('express');
const crypto    = require('crypto');
const bcrypt    = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const db        = require('../db');
const { requireAuth } = require('../middleware/auth');
const { sendPasswordResetEmail, sendWelcomeEmail } = require('../services/email');
const { seedOrg } = require('../services/seedOrg');
const { isPlatformOwner } = require('../services/owner');
const { signToken, verifyTokenSignatureOnly } = require('../services/tokens');
const { emailProblem } = require('../services/validation');
const { logEvent } = require('../services/audit');
const { claimForLogin, claimForEnrolment } = require('../services/deviceClaim');
const { hashPassword, DUMMY_HASH } = require('../services/password');
const { createHandoff, redeemHandoff } = require('../services/handoff');
const { hashKey } = require('../services/enrolmentKeys');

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

// Handoff redemption: 20 per 15 minutes per IP. Codes are 256-bit, so this
// only bounds load, not guessing.
const handoffLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please sign in with your email and password.' },
});

// ── POST /api/auth/handoff  { code } ──────────────────────────────────────────
// PUBLIC (rate limited). Exchanges a single-use signup code for a console
// session. Unknown, expired and used codes all get the same 401.
router.post('/handoff', handoffLimiter, async (req, res) => {
  try {
    const out = await db.withTransaction(async (client) => {
      const userId = await redeemHandoff(client.query.bind(client), req.body?.code);
      if (!userId) return null;
      const { rows: [u] } = await client.query(
        `SELECT u.id, u.email, u.org_id, u.status, u.can_access_console, COALESCE(m.role, u.role) AS role
           FROM users u LEFT JOIN memberships m ON m.user_id = u.id AND m.org_id = u.org_id
          WHERE u.id = $1`, [userId]);
      if (!u || u.status !== 'active' || !u.can_access_console) return null;
      return signToken({ userId: u.id, email: u.email, orgId: u.org_id, role: u.role, canAccessConsole: true });
    });
    if (!out) return res.status(401).json({ error: 'This sign-in link has expired or was already used', code: 'handoff_invalid' });
    res.json({ token: out });
  } catch (err) {
    console.error('[auth] handoff failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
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

    const hash = await hashPassword(password);

    // 14-day trial
    const trialEnd = new Date();
    trialEnd.setDate(trialEnd.getDate() + 14);

    // Organisation, owner user, owner membership and default policy are one
    // transaction: an org is never committed without its seed (an unseeded org
    // makes /api/policy answer with zero rules), and never without a membership.
    const { orgId, userId, handoffCode } = await db.withTransaction(async (client) => {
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

      await seedOrg(orgId, { client });
      const handoffCode = await createHandoff(client, userId);
      return { orgId, userId, handoffCode };
    });

    // Send welcome email (non-blocking)
    try {
      await sendWelcomeEmail({ email: cleanEmail, name: name.trim(), company: company.trim() });
    } catch (emailErr) {
      console.error('[auth] Welcome email failed:', emailErr.message);
    }

    // The marketing site redirects to the console with this single-use code;
    // the console exchanges it at POST /api/auth/handoff. No session token is
    // put in a URL.
    res.status(201).json({
      success: true,
      handoff_code: handoffCode,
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
    const valid = canUsePassword
      ? await bcrypt.compare(password, user.password)
      : await bcrypt.compare(password, DUMMY_HASH).then(() => false);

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

      return claimForLogin(client, req, user, claim);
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

// ── POST /api/auth/enrol ──────────────────────────────────────────────────────
// Managed Chrome profiles (docs/SCHEMA-MAPPING.md §3.5). Unauthenticated: the
// enrolment key is the credential. The email is asserted by the client and the
// key is readable on every managed machine, so this proves "a managed browser of
// this org", not "this person": enrolled tokens never pass a role gate
// (requireRole), and revoking the key kills them on the next request.
// Never creates a user.
const limit = (name, fallback) => () => Number(process.env[name] || fallback);
const enrolIpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: limit('ENROL_IP_LIMIT', 600), // a whole office can share one NAT address
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many enrolment attempts. Please try again later.', code: 'rate_limited' },
});
const enrolKeyLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: limit('ENROL_KEY_LIMIT', 3000),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `ek:${hashKey(String(req.body?.enrolment_key ?? ''))}`,
  message: { error: 'Too many enrolment attempts. Please try again later.', code: 'rate_limited' },
});

router.post('/enrol', enrolIpLimiter, enrolKeyLimiter, async (req, res) => {
  const { enrolment_key, email, device_id } = req.body || {};
  if (typeof enrolment_key !== 'string' || !enrolment_key || enrolment_key.length > 200) {
    return res.status(400).json({ error: 'enrolment_key is required', code: 'validation_failed' });
  }
  if (typeof email !== 'string' || !email || email.length > 254) {
    return res.status(400).json({ error: 'email is required', code: 'validation_failed' });
  }
  if (typeof device_id !== 'string' || !UUID_RE.test(device_id)) {
    return res.status(400).json({ error: 'device_id must be a UUID', code: 'invalid_device_id' });
  }
  const cleanEmail = email.toLowerCase().trim();

  // Optional proof of possession, needed only to claim an anonymous device.
  let proofSub = null;
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    try {
      const p = verifyTokenSignatureOnly(header.slice(7));
      proofSub = Number(p.sub ?? p.id);
    } catch { proofSub = null; }
  }

  try {
    const invalidKey = { status: 403, body: { error: 'This enrolment key is not valid', code: 'enrol_invalid_key' } };
    const result = await db.withTransaction(async (client) => {
      const { rows: [key] } = await client.query(
        `SELECT id, org_id, revoked_at FROM org_enrolment_keys WHERE key_hash = $1`,
        [hashKey(enrolment_key)]
      );
      if (!key) {
        console.warn('[auth] enrol with an unknown key');
        return invalidKey;
      }
      if (key.revoked_at) {
        await logEvent({
          client, req, orgId: key.org_id,
          eventType: 'enrol.revoked_key', resourceType: 'enrolment_key', resourceId: key.id,
          details: { email: cleanEmail },
        });
        return invalidKey;
      }

      const { rows: [user] } = await client.query(
        `SELECT u.id, u.email, u.name, u.org_id, COALESCE(m.role, u.role) AS role, o.name AS org_name
           FROM users u
           JOIN organisations o ON o.id = u.org_id
           LEFT JOIN memberships m ON m.user_id = u.id AND m.org_id = u.org_id
          WHERE u.email = $1 AND u.org_id = $2 AND u.status = 'active' AND u.auth_kind = 'password'`,
        [cleanEmail, key.org_id]
      );
      if (!user) {
        await logEvent({
          client, req, orgId: key.org_id,
          eventType: 'enrol.unknown_email', resourceType: 'enrolment_key', resourceId: key.id,
          details: { email: cleanEmail },
        });
        return { status: 403, body: { error: 'This account is not part of the organisation', code: 'enrol_unknown_email' } };
      }

      const outcome = await claimForEnrolment(client, req, user, {
        deviceId: device_id,
        proofSub,
        userAgent: (req.headers['user-agent'] || '').slice(0, 500) || null,
      });
      if (outcome.error) {
        return { status: outcome.error.status, body: { error: outcome.error.message, code: outcome.error.code } };
      }

      await client.query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]);
      await logEvent({
        client, req, orgId: key.org_id, userId: user.id,
        eventType: 'enrol.succeeded', resourceType: 'enrolment_key', resourceId: key.id,
        details: { device_row_id: outcome.did },
      });

      return {
        status: 200,
        body: {
          token: signToken({
            userId: user.id, email: user.email, orgId: user.org_id, role: user.role,
            authKind: 'enrolled', deviceRowId: outcome.did, enrolmentKeyId: key.id,
          }),
          auth_kind: 'enrolled',
          user: { id: user.id, email: user.email, name: user.name },
          org: { id: user.org_id, name: user.org_name },
          device: { claimed: !!outcome.claimed, rotate_device_id: !!outcome.rotate },
        },
      };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    console.error('[auth] enrol failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /api/auth/me ───────────────────────────────────────────────────────────
router.get('/me', requireAuth, async (req, res) => {
  console.log('[auth] /me request for user:', req.user?.id);
  try {
    const [userRes] = await Promise.all([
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
    ]);
    if (!userRes.rows.length) return res.status(404).json({ error: 'User not found' });
    const row = userRes.rows[0];

    const orgName = row.org_name_from_org || null;

    const user = {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
      status: row.status,
      created_at: row.created_at,
      password_needs_reset: row.password_needs_reset,
      // An enrolled session never reaches the console, whatever the user's flag says.
      can_access_console: req.user.auth_kind === 'enrolled' ? false : row.can_access_console,
      auth_kind: req.user.auth_kind,
      org_name: orgName,
      trial_ends_at: row.trial_ends_at || null,
      subscription_status: row.subscription_status || null,
      plan: row.plan || null,
      // Platform owners see the owner-only usage page in the console.
      is_platform_owner: isPlatformOwner(req.user),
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
    if (req.user.auth_kind === 'enrolled') {
      return res.status(400).json({ error: 'A managed session cannot change the password' });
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
    const hashed = await hashPassword(new_password);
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

    const hash = await hashPassword(newPassword);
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
