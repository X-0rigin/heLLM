console.log('NODE_ENV:', process.env.NODE_ENV)
console.log('DATABASE_URL exists:', !!process.env.DATABASE_URL)
console.log('DATABASE_URL host:',
  process.env.DATABASE_URL
    ? process.env.DATABASE_URL.split('@')[1]?.split('/')[0]
    : 'NOT SET'
)

const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection:', reason);
  process.exit(1);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
  process.exit(1);
});

const migrationsDir = __dirname;

async function waitForDB(pool, retries = 10, delay = 3000) {
  for (let i = 0; i < retries; i++) {
    try {
      await pool.query('SELECT 1');
      console.log('Database ready!');
      return true;
    } catch (err) {
      console.log(`DB not ready, attempt ${i + 1}/${retries}. Waiting ${delay}ms...`);
      await new Promise(r => setTimeout(r, delay));
    }
  }
  throw new Error('Database not reachable after retries');
}

async function migrate() {
  // PGSSLMODE=disable turns TLS off for a local Postgres (same rule as src/db.js);
  // never honoured in production, so a stray .env value cannot downgrade a prod run.
  const disableSsl = process.env.PGSSLMODE === 'disable' && process.env.NODE_ENV !== 'production';
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: disableSsl ? false : { rejectUnauthorized: false },
  });

  await waitForDB(pool);

  const client = await pool.connect();
  // Migrations report what they normalised/backfilled via RAISE NOTICE; without a
  // listener pg drops those, and the deploy log would show only "complete".
  client.on('notice', (n) => console.log(`   notice: ${n.message}`));

  try {
    // Ensure migrations tracking table exists
    await client.query(`
      CREATE TABLE IF NOT EXISTS _migrations (
        id SERIAL PRIMARY KEY,
        filename VARCHAR(255) UNIQUE,
        ran_at TIMESTAMP DEFAULT NOW()
      )
    `);

    // Discover and sort all .sql files in order
    const files = fs.readdirSync(migrationsDir)
      .filter(f => f.endsWith('.sql'))
      .sort();

    console.log('Running migrations in order:');
    files.forEach(f => console.log(' -', f));

    for (const file of files) {
      // Skip already-run migrations
      const ran = await client.query(
        'SELECT id FROM _migrations WHERE filename = $1',
        [file]
      );
      if (ran.rows.length > 0) {
        console.log(`⏭  ${file} already ran, skipping`);
        continue;
      }

      console.log(`Running: ${file}`);
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');

      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO _migrations (filename) VALUES ($1)',
          [file]
        );
        await client.query('COMMIT');
        console.log(`✅ ${file} complete`);
      } catch (err) {
        await client.query('ROLLBACK');
        // Skip "already exists" errors (table or column)
        if (err.code === '42P07' || err.code === '42701') {
          console.log(`⚠️  ${file} skipped (already exists)`);
          continue;
        }
        console.error('Migration failed full error:');
        console.error(JSON.stringify(err, null, 2));
        console.error('Message:', err.message);
        console.error('Code:', err.code);
        console.error('Detail:', err.detail);
        console.error('Hint:', err.hint);
        console.error('Stack:', err.stack);
        console.error('String:', String(err));
        process.exit(1);
      }
    }

    console.log('All migrations completed successfully.');
  } finally {
    client.release();
    await pool.end();
  }
}

migrate();
