// Single-use sign-in handoff: a 256-bit random code, valid for 2 minutes,
// redeemable once. Stored as a SHA-256 hash so a database read cannot replay it.
const crypto = require('crypto');

const TTL_SECONDS = 120;
const hash = (code) => crypto.createHash('sha256').update(code).digest('hex');

// Creates a code for `userId` on the caller's transaction client.
async function createHandoff(client, userId) {
  const code = crypto.randomBytes(32).toString('base64url');
  await client.query(
    `INSERT INTO auth_handoffs (code_hash, user_id, expires_at) VALUES ($1, $2, NOW() + make_interval(secs => $3))`,
    [hash(code), userId, TTL_SECONDS]
  );
  // Expired codes are useless; clear them as new ones are made.
  await client.query(`DELETE FROM auth_handoffs WHERE expires_at < NOW() - INTERVAL '1 day'`);
  return code;
}

// Marks the code used and returns its user id, or null if unknown, expired or
// already used. Atomic: two concurrent redemptions cannot both succeed.
async function redeemHandoff(q, code) {
  if (typeof code !== 'string' || code.length < 32 || code.length > 64) return null;
  const { rows: [row] } = await q(
    `UPDATE auth_handoffs SET used_at = NOW()
      WHERE code_hash = $1 AND used_at IS NULL AND expires_at > NOW()
      RETURNING user_id`, [hash(code)]
  );
  return row ? row.user_id : null;
}

module.exports = { createHandoff, redeemHandoff, TTL_SECONDS };
