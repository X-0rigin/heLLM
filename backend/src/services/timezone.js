const db = require('../db');

// IANA timezone names come from the browser; only names Postgres knows are used.
// Resolves the name, 'UTC' when absent, or null when invalid.
const TZ_SHAPE = /^[A-Za-z][A-Za-z0-9_+\-]*(\/[A-Za-z0-9_+\-]+){0,2}$/;

async function resolveTimezone(raw) {
  if (raw === undefined || raw === '') return 'UTC';
  if (typeof raw !== 'string' || raw.length > 64 || !TZ_SHAPE.test(raw)) return null;
  const { rows } = await db.query('SELECT 1 FROM pg_timezone_names WHERE name = $1', [raw]);
  return rows.length ? raw : null;
}

module.exports = { resolveTimezone };
