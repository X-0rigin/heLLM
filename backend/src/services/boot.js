// Boot-time checks (ground rule 6). Pure functions so they can be unit-tested;
// server.js decides what to do with the result (exit or warn).

const PLACEHOLDER = /^(change_this|replace_me|your_|xxx|secret$|password$)/i;
const MIN_SECRET_LENGTH = 32;

// Returns { ok: true, warning? } or { ok: false, error }.
function checkJwtSecret(secret) {
  if (typeof secret !== 'string' || secret.length === 0 || PLACEHOLDER.test(secret)) {
    return { ok: false, error: 'JWT_SECRET is missing or a placeholder. Refusing to start.' };
  }
  // Length is warned, not enforced, until the production value has been
  // confirmed or rotated (docs/SCHEMA-MAPPING.md §3.2, JWT precondition).
  if (secret.length < MIN_SECRET_LENGTH) {
    return { ok: true, warning: `JWT_SECRET is ${secret.length} characters; rotate to at least ${MIN_SECRET_LENGTH}.` };
  }
  return { ok: true };
}

// Resolves { ok: true } or { ok: false, error }.
async function checkDatabase(db) {
  try {
    await db.query('SELECT 1');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: `database unreachable: ${err.message}` };
  }
}

module.exports = { checkJwtSecret, checkDatabase, MIN_SECRET_LENGTH };
