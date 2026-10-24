// Shared input rules (ground rule 13: one module, not inline literals).

// Synthetic addresses for anonymous device identities live under this domain
// (docs/SCHEMA-MAPPING.md §3.2). No human-facing path may create one.
const ANONYMOUS_EMAIL_DOMAIN = 'anonymous.hellm.invalid';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254; // organisations.admin_email is VARCHAR(255)

// Returns null when the address is acceptable for a human account, else a
// user-facing reason.
function emailProblem(email) {
  if (typeof email !== 'string') return 'Invalid email format';
  const clean = email.trim();
  if (clean.length === 0 || clean.length > MAX_EMAIL_LENGTH) return 'Invalid email format';
  if (!EMAIL_RE.test(clean)) return 'Invalid email format';
  if (clean.toLowerCase().endsWith('@' + ANONYMOUS_EMAIL_DOMAIN)) return 'Invalid email format';
  return null;
}

module.exports = { emailProblem, ANONYMOUS_EMAIL_DOMAIN };
