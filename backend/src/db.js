const { Pool } = require('pg');
require('dotenv').config();

const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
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

module.exports = {
  query: (text, params) => pool.query(text, params),
  pool,
};
