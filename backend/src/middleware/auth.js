const db = require('../db');
const { verifyToken } = require('../services/tokens');

// ── Identity-failure status (feature flag) ───────────────────────────────────
// An identity failure means the token is well-formed but no longer identifies a
// user the server will serve: unknown or inactive user, revoked membership.
// Extensions before 2.2.0 clear their token only on 401 and treat 403 as a
// transient failed sync, so these stay 401 until 2.2.0 is the installed majority.
// Set AUTH_IDENTITY_DENIAL_403=true to switch (docs/SCHEMA-MAPPING.md §3.2).
// Read per request so tests and operators can flip it without a restart.
function identityDenialStatus() {
  return process.env.AUTH_IDENTITY_DENIAL_403 === 'true' ? 403 : 401;
}

// Every denial carries a stable `code` so clients can tell middleware denials
// from route-level errors that happen to share a status.
function deny(res, status, code, error) {
  return res.status(status).json({ error, code });
}

// One round-trip: the user, the org the token names (or the user's active org
// when the token predates org claims), and the membership that ties them.
const IDENTITY_SQL = `
  SELECT u.id, u.email, u.name, u.status, u.can_access_console, u.auth_kind,
         u.role      AS user_role,
         u.org_id    AS user_org_id,
         m.role      AS membership_role,
         o.id        AS org_id,
         o.kind      AS org_kind,
         o.plan      AS org_plan,
         d.id        AS device_row_id,
         d.user_id   AS device_user_id,
         d.revoked_at AS device_revoked_at,
         k.id        AS enrolment_key_id,
         k.org_id    AS enrolment_key_org_id,
         k.revoked_at AS enrolment_key_revoked_at
    FROM users u
    LEFT JOIN organisations o ON o.id = COALESCE($2::int, u.org_id)
    LEFT JOIN memberships   m ON m.user_id = u.id AND m.org_id = o.id
    LEFT JOIN devices       d ON d.id = $3::int
    LEFT JOIN org_enrolment_keys k ON k.id = $4::int
   WHERE u.id = $1`;

async function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return deny(res, 401, 'token_missing', 'Missing or invalid Authorization header');
  }

  let payload;
  try {
    payload = verifyToken(header.slice(7));
  } catch {
    return deny(res, 401, 'token_invalid', 'Invalid or expired token');
  }

  // New tokens carry `sub`; tokens issued before the cutover carry only `id`.
  const userId = Number(payload.sub ?? payload.id);
  if (!Number.isInteger(userId) || userId < 1) {
    return deny(res, 401, 'token_invalid', 'Invalid or expired token');
  }
  const tokenOrgId = Number.isInteger(payload.org_id) ? payload.org_id : null;
  const did        = Number.isInteger(payload.did) ? payload.did : null;
  const enrolled   = payload.auth_kind === 'enrolled';
  const ekid       = enrolled && Number.isInteger(payload.ekid) ? payload.ekid : null;

  let row;
  try {
    ({ rows: [row] } = await db.query(IDENTITY_SQL, [userId, tokenOrgId, did, ekid]));
  } catch (err) {
    console.error('[auth] identity lookup failed:', err.message);
    return res.status(500).json({ error: 'Internal server error' });
  }

  if (!row) {
    return deny(res, identityDenialStatus(), 'user_not_found', 'This account no longer exists');
  }
  if (row.status && row.status !== 'active') {
    return deny(res, identityDenialStatus(), 'user_inactive', 'This account is inactive');
  }
  // A token for an org the user neither belongs to nor has as active org is refused.
  if (tokenOrgId !== null && row.membership_role === null && row.user_org_id !== tokenOrgId) {
    return deny(res, identityDenialStatus(), 'membership_revoked', 'Your access to this organisation has been removed');
  }
  if (tokenOrgId !== null && row.org_id === null) {
    return deny(res, identityDenialStatus(), 'membership_revoked', 'This organisation no longer exists');
  }
  // Device-bound tokens: the device must still exist, still be attributed to this
  // user (a claim re-points it, killing the anonymous token), and not be revoked.
  if (did !== null) {
    if (!row.device_row_id || row.device_user_id !== row.id) {
      return deny(res, identityDenialStatus(), 'login_required', 'Sign in to continue');
    }
    if (row.device_revoked_at) {
      return deny(res, identityDenialStatus(), 'device_revoked', 'This device has been revoked');
    }
  }
  // Enrolled tokens live only as long as the key that minted them.
  if (enrolled && (!row.enrolment_key_id || row.enrolment_key_revoked_at || row.enrolment_key_org_id !== row.org_id)) {
    return deny(res, identityDenialStatus(), 'enrolment_revoked', 'This managed session is no longer valid');
  }

  req.user = {
    id:                 row.id,
    email:              row.email,
    name:               row.name,
    org_id:             row.org_id ?? row.user_org_id ?? null,
    // Role comes from the database, never from the token, so a change takes
    // effect on the next request. users.role is the fallback until migration 028.
    role:               row.membership_role ?? row.user_role,
    status:             row.status,
    org_kind:           row.org_kind ?? null,
    plan:               row.org_plan ?? null,
    can_access_console: !!row.can_access_console,
    auth_kind:          enrolled ? 'enrolled' : row.auth_kind,
    did,
  };
  next();
}

// Authorization gate. Must run AFTER requireAuth (relies on req.user).
// Usage: router.post('/', requireAuth, requireRole('admin'), handler)
//
// `owner` satisfies requireRole('admin') only for a team organisation and a
// password identity: device identities are owner of their personal workspace
// but are denied on every role-gated route.
function requireRole(...allowedRoles) {
  return function (req, res, next) {
    if (!req.user) {
      // Misuse: requireRole placed before requireAuth.
      return res.status(500).json({ error: 'Authorization misconfigured' });
    }
    const { role, org_kind, auth_kind } = req.user;
    // Enrolled sessions assert their email rather than prove it, so whatever the
    // user's role, they never pass a role gate. Admins sign in with a password.
    if (auth_kind === 'device' || auth_kind === 'enrolled') {
      return deny(res, 403, 'forbidden', 'Forbidden: insufficient privileges');
    }
    let allowed = allowedRoles.includes(role);
    if (!allowed && role === 'owner' && allowedRoles.includes('admin')) {
      allowed = org_kind === 'team';
    }
    if (!allowed) {
      return deny(res, 403, 'forbidden', 'Forbidden: insufficient privileges');
    }
    next();
  };
}

module.exports = { requireAuth, requireRole };
