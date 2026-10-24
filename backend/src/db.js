const { Pool } = require('pg');
require('dotenv').config();

// Railway's DATABASE_URL requires TLS. Local Postgres usually has no TLS at all, and
// pg rejects a plain server when `ssl` is set, so PGSSLMODE=disable turns it off for
// local development/tests. It is never honoured when NODE_ENV=production, so a value
// left in a developer's .env cannot downgrade a run against the production database.
// (src/migrations/run.js applies the same rule.)
const disableSsl = process.env.PGSSLMODE === 'disable' && process.env.NODE_ENV !== 'production';
const ssl = disableSsl ? false : { rejectUnauthorized: false };

const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
      max: 10,
    })
  : new Pool({
      host:     process.env.DB_HOST     || 'localhost',
      port:     Number(process.env.DB_PORT) || 5432,
      database: process.env.DB_NAME     || 'hellm',
      user:     process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
      max: 10,
    });

// Test connection on startup
pool.connect((err, client, release) => {
  if (err) {
    console.error('[db] Connection error:', err.message);
  } else {
    console.log('[db] Connected successfully');
    release();
  }
});

pool.on('error', (err) => {
  console.error('[db] Unexpected error:', err.message);
});

// Runs fn(client) inside one transaction on one checked-out client.
// COMMIT on success, ROLLBACK on throw (the original error is rethrown), and the
// client is always released. Every multi-write request must go through this
// (ground rule 11); never mix `db.query` (pool) with the client inside fn, because
// pool queries run on other connections and cannot see uncommitted rows.
async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      console.error('[db] ROLLBACK failed:', rollbackErr.message);
    }
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  query: (text, params) => pool.query(text, params),
  withTransaction,
  pool,
};
