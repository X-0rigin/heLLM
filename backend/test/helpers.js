// Shared test bootstrap. Tests run against a real Postgres (raw SQL is the product),
// so DATABASE_URL must point at a throwaway database whose name contains "test";
// every file truncates all tenant tables before it starts.
//
//   createdb hellm_test
//   DATABASE_URL=postgresql://localhost:5432/hellm_test PGSSLMODE=disable npm run migrate
//   npm test
//
// Files run one at a time (--test-concurrency=1 in package.json) because they share
// the database and each truncates it.
//
// Env defaults below exist only so the tests never pick up a developer's real .env.

const url = process.env.DATABASE_URL || '';
if (!/test/i.test(url)) {
  console.error('Refusing to run tests: DATABASE_URL must name a database containing "test" (got: ' + (url || 'unset') + ').');
  process.exit(1);
}
process.env.PGSSLMODE     = process.env.PGSSLMODE     || 'disable';
process.env.JWT_SECRET    = process.env.JWT_SECRET    || 'test-secret-test-secret-test-secret-123456';
process.env.SETUP_SECRET  = process.env.SETUP_SECRET  || 'test-setup-secret';
process.env.NODE_ENV      = 'test';

const db = require('../src/db');

const TENANT_TABLES = [
  'contact_messages', 'audit_logs', 'org_enrolment_keys', 'carry_access_targets', 'carry_access', 'transfers', 'contexts', 'messages', 'conversations', 'user_groups', 'groups', 'violations',
  'rules', 'llms', 'settings', 'devices', 'memberships', 'users', 'organisations',
];

async function resetDb() {
  // Two tests rename `settings` to force a seed failure; if a run was killed
  // in between, repair before truncating so one crash cannot poison the suite.
  await db.query(`ALTER TABLE IF EXISTS settings_broken RENAME TO settings`);
  await db.query(`TRUNCATE ${TENANT_TABLES.join(', ')} RESTART IDENTITY CASCADE`);
}

// Starts the Express app on an ephemeral port; returns { baseUrl, close }.
function startApp() {
  const app = require('../src/app');
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        // Waits for alert work started by requests before the pool is closed.
        close: async () => { await new Promise((r) => server.close(r)); await require('../src/services/alerts').settled(); },
      });
    });
  });
}

async function count(table, where = '', params = []) {
  const { rows } = await db.query(`SELECT COUNT(*)::int AS n FROM ${table} ${where}`, params);
  return rows[0].n;
}

module.exports = { db, resetDb, startApp, count };
