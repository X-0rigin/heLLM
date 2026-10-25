// Anonymous device registration (docs/SCHEMA-MAPPING.md §3.2, flow 1).
//
// POST /api/devices/register   Body: { device_id: uuid, extension_version?: string }
//
// First sighting of a device_id provisions, in ONE transaction: an anonymous
// user (auth_kind = 'device', synthetic server-generated email, no password), a
// personal organisation (kind = 'personal', plan = 'free'), an owner membership,
// the device row and the default policy. A failure rolls all of it back, so a
// personal org is never committed unseeded (an unseeded org would make
// /api/policy answer with zero rules).
//
// A known device gets a fresh short-lived token ONLY while its user is still a
// device identity. Once a password user has claimed it (login with device_id),
// register answers 401 login_required and never mints that user's token:
// possession of a device_id must not become a password-free login.
//
// Role-agnostic by design: this is the unauthenticated bootstrap; it has its
// own rate limiter (ground rule 11).

const express   = require('express');
const crypto    = require('crypto');
const rateLimit = require('express-rate-limit');
const db        = require('../db');
const { seedOrg }   = require('../services/seedOrg');
const { signToken } = require('../services/tokens');
const { logEvent }  = require('../services/audit');
const { ANONYMOUS_EMAIL_DOMAIN } = require('../services/validation');

const router = express.Router();

const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many registration attempts. Please try again later.', code: 'rate_limited' },
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Email and display name are derived from a server-side random, never from the
// device_id, because the email travels into tokens, violations and the console
// while the device_id is a secret.
function anonymousIdentity() {
  const hex = crypto.randomBytes(8).toString('hex');
  return {
    email: `device-${hex}@${ANONYMOUS_EMAIL_DOMAIN}`,
    name:  `Anonymous device ${hex.slice(0, 8)}`,
  };
}

const DEVICE_SQL = `
  SELECT d.id AS device_row_id, d.user_id, d.revoked_at,
         u.email, u.name, u.status, u.auth_kind, u.org_id,
         o.name AS org_name, o.plan, o.kind AS org_kind,
         m.role
    FROM devices d
    JOIN users u              ON u.id = d.user_id
    LEFT JOIN organisations o ON o.id = u.org_id
    LEFT JOIN memberships m   ON m.user_id = u.id AND m.org_id = u.org_id
   WHERE d.device_id = $1
   FOR UPDATE OF d`;

router.post('/register', registerLimiter, async (req, res) => {
  const { device_id, extension_version } = req.body || {};
  if (typeof device_id !== 'string' || !UUID_RE.test(device_id)) {
    return res.status(400).json({ error: 'device_id must be a UUID', code: 'invalid_device_id' });
  }
  if (extension_version !== undefined && (typeof extension_version !== 'string' || extension_version.length > 50)) {
    return res.status(400).json({ error: 'extension_version must be a short string', code: 'invalid_extension_version' });
  }
  const userAgent = (req.headers['user-agent'] || '').slice(0, 500) || null;

  try {
    const result = await db.withTransaction(async (client) => {
      // Serialise concurrent first registrations of the same device_id.
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [device_id]);

      const { rows: [existing] } = await client.query(DEVICE_SQL, [device_id]);

      if (existing) {
        if (existing.revoked_at) {
          return { status: 403, body: { error: 'This device has been revoked', code: 'device_revoked' } };
        }
        if (existing.status !== 'active') {
          return { status: 403, body: { error: 'This account is inactive', code: 'user_inactive' } };
        }
        if (existing.auth_kind !== 'device') {
          // Claimed device: tokens come only from /api/auth/login.
          return { status: 401, body: { error: 'Sign in to continue', code: 'login_required' } };
        }

        await client.query(
          `UPDATE devices SET last_seen_at = NOW(), user_agent = $2, extension_version = COALESCE($3, extension_version)
            WHERE id = $1`,
          [existing.device_row_id, userAgent, extension_version ?? null]
        );
        await client.query(`UPDATE users SET last_login_at = NOW() WHERE id = $1`, [existing.user_id]);

        return {
          status: 200,
          body: {
            token: signToken({
              userId: existing.user_id, email: existing.email, orgId: existing.org_id,
              role: existing.role ?? 'owner', authKind: 'device', deviceRowId: existing.device_row_id,
            }),
            created: false,
            user: { id: existing.user_id, email: existing.email, name: existing.name },
            org:  { id: existing.org_id, name: existing.org_name, plan: existing.plan, kind: existing.org_kind, role: existing.role ?? 'owner' },
          },
        };
      }

      // First sighting. Register is unauthenticated and each new device_id costs a
      // whole tenant (org, user, membership, device, seed), so a global hourly cap
      // bounds database growth from a flood of fresh UUIDs; re-registrations above
      // are unaffected. Reclamation: scripts/cleanup-personal-orgs.js.
      const cap = Number(process.env.PERSONAL_ORG_HOURLY_CAP || 300);
      const { rows: [{ recent }] } = await client.query(
        `SELECT COUNT(*)::int AS recent FROM organisations
          WHERE kind = 'personal' AND created_at > NOW() - INTERVAL '1 hour'`
      );
      if (recent >= cap) {
        console.warn(`[devices] provisioning paused: ${recent} personal orgs created in the last hour (cap ${cap})`);
        return { status: 503, headers: { 'Retry-After': '3600' }, body: { error: 'Device registration is temporarily paused', code: 'provisioning_paused' } };
      }

      const identity = anonymousIdentity();

      const { rows: [org] } = await client.query(
        `INSERT INTO organisations (name, admin_email, subscription_status, plan, signup_source, kind)
         VALUES ($1, NULL, 'active', 'free', 'device', 'personal')
         RETURNING id, name, plan, kind`,
        [`${identity.name}'s workspace`]
      );

      // users.role mirror is 'employee': a device identity must never pass the
      // admin gate through the users.role fallback.
      const { rows: [user] } = await client.query(
        `INSERT INTO users (email, password, name, role, status, can_access_console, password_needs_reset,
                            activated_at, last_login_at, org_id, auth_kind)
         VALUES ($1, NULL, $2, 'employee', 'active', false, false, NOW(), NOW(), $3, 'device')
         RETURNING id, email, name`,
        [identity.email, identity.name, org.id]
      );

      await client.query(
        `INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, 'owner')`,
        [user.id, org.id]
      );

      const { rows: [device] } = await client.query(
        `INSERT INTO devices (device_id, user_id, user_agent, extension_version)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [device_id, user.id, userAgent, extension_version ?? null]
      );

      await seedOrg(org.id, { orgName: org.name, client, carryEnabled: true });

      await logEvent({
        client, req,
        orgId: org.id, userId: user.id,
        eventType: 'device.registered', resourceType: 'device', resourceId: device.id,
        details: { device_row_id: device.id, extension_version: extension_version ?? null },
      });

      return {
        status: 200,
        body: {
          token: signToken({
            userId: user.id, email: user.email, orgId: org.id,
            role: 'owner', authKind: 'device', deviceRowId: device.id,
          }),
          created: true,
          user: { id: user.id, email: user.email, name: user.name },
          org:  { id: org.id, name: org.name, plan: org.plan, kind: org.kind, role: 'owner' },
        },
      };
    });

    if (result.headers) res.set(result.headers);
    res.status(result.status).json(result.body);
  } catch (err) {
    console.error('[devices] register failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
