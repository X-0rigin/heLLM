// Browser timezone names: superseded names that browsers still send (Chrome in
// India reports Asia/Calcutta) resolve to current names Postgres accepts.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { db } = require('./helpers');
const { resolveTimezone, LEGACY_ZONES } = require('../src/services/timezone');

after(async () => { await db.pool.end(); });

test('superseded browser names resolve to their current name', async () => {
  assert.equal(await resolveTimezone('Asia/Calcutta'), 'Asia/Kolkata');
  assert.equal(await resolveTimezone('Europe/Kiev'), 'Europe/Kyiv');
  assert.equal(await resolveTimezone('America/Buenos_Aires'), 'America/Argentina/Buenos_Aires');
});

test('every mapped name is one Postgres knows', async () => {
  const targets = Object.values(LEGACY_ZONES);
  const { rows } = await db.query('SELECT name FROM pg_timezone_names WHERE name = ANY($1)', [targets]);
  const known = new Set(rows.map(r => r.name));
  assert.deepEqual(targets.filter(t => !known.has(t)), []);
});

test('current names pass through; absent defaults to UTC; junk is refused', async () => {
  assert.equal(await resolveTimezone('Asia/Kolkata'), 'Asia/Kolkata');
  assert.equal(await resolveTimezone(undefined), 'UTC');
  assert.equal(await resolveTimezone('Not/AZone'), null);
  assert.equal(await resolveTimezone("UTC';DROP"), null);
});
