const jwt = require('jsonwebtoken');
const db  = require('../db');

async function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid Authorization header' });
  }

  const token = header.slice(7);
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  // Legacy JWTs (issued before the multi-tenancy / role rollout) may lack org_id
  // and/or role. Fall back to a one-shot DB lookup so existing sessions keep working
  // — and so requireRole doesn't lock a legacy admin out of the console.
  if (payload.org_id === undefined || payload.org_id === null || payload.role === undefined) {
    try {
      const { rows } = await db.query('SELECT org_id, role FROM users WHERE id = $1', [payload.id]);
      if (payload.org_id === undefined || payload.org_id === null) payload.org_id = rows[0]?.org_id ?? null;
      if (payload.role === undefined) payload.role = rows[0]?.role ?? null;
    } catch (err) {
      console.error('[auth] user lookup failed:', err.message);
      return res.status(500).json({ error: 'Internal server error' });
    }
  }

  req.user = payload;
  next();
}

// Authorization gate. Must run AFTER requireAuth (relies on req.user).
// Usage: router.post('/', requireAuth, requireRole('admin'), handler)
// Denies with 403 if the authenticated user's role is not in allowedRoles.
function requireRole(...allowedRoles) {
  return function (req, res, next) {
    if (!req.user) {
      // Misuse: requireRole placed before requireAuth.
      return res.status(500).json({ error: 'Authorization misconfigured' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden: insufficient privileges' });
    }
    next();
  };
}

module.exports = { requireAuth, requireRole };
