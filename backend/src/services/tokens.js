// JWT issuance and verification — the one place token shape is defined.
//
// Claims (docs/SCHEMA-MAPPING.md §3.2):
//   sub        user id as a string (standard claim)
//   id         same user id as a number — kept alongside `sub` until every token
//              issued before 2026-10-24 has expired, then dropped
//   email, org_id, role, auth_kind ('password' | 'device' | 'enrolled'), can_access_console
//   ekid       org_enrolment_keys.id for enrolled tokens
//   did        devices.id for tokens minted via the device path (optional)
//   iss        'hellm'
//
// Compatibility window: verification does NOT enforce the issuer yet, because
// tokens issued before the cutover carry none. A follow-up change enables it,
// requires `sub`, and drops `id`.

const jwt = require('jsonwebtoken');

const ISSUER = 'hellm';
// Device tokens are short-lived: the extension renews them silently by
// re-registering. Password tokens have no silent renewal, so they keep the
// configured lifetime.
const DEVICE_TOKEN_TTL = '1d';
const passwordTokenTtl = () => process.env.JWT_EXPIRES_IN || '7d';

// The `role` claim is the users.role MIRROR value, not the membership role. The
// current middleware reads the role from the database and ignores the claim; the
// claim exists for code that predates memberships (a rolled-back deploy), where
// requireRole trusts it and knows only admin|manager|employee. `owner` therefore
// maps to admin, and a device identity is always `employee`, so under old code it
// can never pass an admin gate. Drop this mapping together with migration 028.
function legacyRoleClaim(role, authKind) {
  if (authKind === 'device' || authKind === 'enrolled') return 'employee';
  return role === 'owner' ? 'admin' : role;
}

function signToken({ userId, email, orgId, role, authKind = 'password', canAccessConsole = false, deviceRowId = null, enrolmentKeyId = null }) {
  const claims = {
    sub:                String(userId),
    id:                 userId,
    email,
    org_id:             orgId ?? null,
    role:               legacyRoleClaim(role, authKind),
    auth_kind:          authKind,
    can_access_console: !!canAccessConsole,
  };
  if (deviceRowId) claims.did = deviceRowId;
  if (enrolmentKeyId) claims.ekid = enrolmentKeyId;
  return jwt.sign(claims, process.env.JWT_SECRET, {
    expiresIn: authKind === 'device' || authKind === 'enrolled' ? DEVICE_TOKEN_TTL : passwordTokenTtl(),
    issuer: ISSUER,
  });
}

// Throws jsonwebtoken's errors on a bad token; callers map them to 401.
function verifyToken(token) {
  return jwt.verify(token, process.env.JWT_SECRET);
}

// Signature check only. Used where a token proves POSSESSION rather than grants
// access (the device claim): an expired device token still shows the caller holds
// that device's storage, and it is never used to authorise anything by itself.
function verifyTokenSignatureOnly(token) {
  return jwt.verify(token, process.env.JWT_SECRET, { ignoreExpiration: true });
}

module.exports = { signToken, verifyToken, verifyTokenSignatureOnly, DEVICE_TOKEN_TTL };
