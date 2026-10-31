// The runner executes every .sql file in src/migrations, tracked or not. A parked
// migration landing there took down boots once (see docs/DEPLOY.md).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const MIGRATIONS = path.join(__dirname, '..', 'src', 'migrations');
const PENDING = path.join(__dirname, '..', '..', 'docs', 'pending-migrations');
const sqlFiles = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.sql')) : []);
const ARMING_GUARD = /hellm\.ship_|current_setting\(\s*'hellm\.|is not armed/i;

test('no migration contains an arming guard', () => {
  const armed = sqlFiles(MIGRATIONS).filter((f) => ARMING_GUARD.test(fs.readFileSync(path.join(MIGRATIONS, f), 'utf8')));
  assert.deepEqual(armed, []);
});

test('no migration is also parked in docs/pending-migrations', () => {
  const pending = new Set(sqlFiles(PENDING));
  assert.deepEqual(sqlFiles(MIGRATIONS).filter((f) => pending.has(f)), []);
});

test('the guard pattern recognises the parked 028', () => {
  const parked = path.join(PENDING, '028_users_drop_role.sql');
  if (fs.existsSync(parked)) assert.match(fs.readFileSync(parked, 'utf8'), ARMING_GUARD);
});
