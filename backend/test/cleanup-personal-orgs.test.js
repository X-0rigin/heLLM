const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const path = require('node:path');
const crypto = require('node:crypto');
const { db, resetDb, count } = require('./helpers');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'cleanup-personal-orgs.js');
const run = (args = [], env = {}) =>
  new Promise((resolve) =>
    execFile(process.execPath, [SCRIPT, ...args], { env: { ...process.env, ...env }, timeout: 60_000 },
      (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr })));

const ids = {};
before(async () => {
  await resetDb();
  await db.withTransaction(async (c) => {
    const personal = async (name, { status = 'active', lastSeenDaysAgo = 0, withDevice = true, revoked = false } = {}) => {
      const org = (await c.query(`INSERT INTO organisations (name, kind, plan) VALUES ($1, 'personal', 'free') RETURNING id`, [name])).rows[0].id;
      const user = (await c.query(
        `INSERT INTO users (email, org_id, auth_kind, role, status) VALUES ($1, $2, 'device', 'employee', $3) RETURNING id`,
        [`device-${crypto.randomBytes(4).toString('hex')}@anonymous.hellm.invalid`, org, status]
      )).rows[0].id;
      await c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, 'owner')`, [user, org]);
      await c.query(`INSERT INTO rules (org_id, keyword, action, scope, scope_id) VALUES ($1, 'k', 'warn', 'user', $2)`, [org, user]);
      await c.query(`INSERT INTO rules (org_id, keyword, action, scope) VALUES ($1, 'org-rule', 'warn', 'org')`, [org]);
      if (withDevice) {
        await c.query(
          `INSERT INTO devices (device_id, user_id, last_seen_at, revoked_at) VALUES ($1, $2, NOW() - ($3::int * INTERVAL '1 day'), $4)`,
          [crypto.randomUUID(), user, lastSeenDaysAgo, revoked ? new Date() : null]
        );
      }
      return org;
    };
    ids.live     = await personal('live', { lastSeenDaysAgo: 1 });
    ids.stale    = await personal('stale', { lastSeenDaysAgo: 45 });
    ids.claimed  = await personal('claimed-away', { status: 'inactive', lastSeenDaysAgo: 0 });
    ids.noDevice = await personal('no-device', { withDevice: false });
    ids.revoked  = await personal('revoked', { revoked: true, lastSeenDaysAgo: 0 });
    // a personal org that somehow holds a password member is never touched
    ids.mixed = (await c.query(`INSERT INTO organisations (name, kind, plan) VALUES ('mixed', 'personal', 'free') RETURNING id`)).rows[0].id;
    await c.query(`INSERT INTO users (email, password, org_id, role) VALUES ('human@x.test', 'x', $1, 'employee')`, [ids.mixed]);
    ids.team = (await c.query(`INSERT INTO organisations (name) VALUES ('team') RETURNING id`)).rows[0].id;
    await c.query(`INSERT INTO users (email, password, org_id, role) VALUES ('t@x.test', 'x', $1, 'admin')`, [ids.team]);
  });
});
after(() => db.pool.end());

test('dry run reports eligible orgs and deletes nothing', async () => {
  const r = await run(['--dry-run']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /4 personal organisation\(s\) eligible/);
  assert.equal(await count('organisations'), 7);
});

test('reclaims stale, claimed-away, device-less and revoked personal orgs; keeps live, mixed and team', async () => {
  const r = await run();
  assert.equal(r.code, 0, r.stderr);
  const { rows } = await db.query(`SELECT id FROM organisations ORDER BY id`);
  assert.deepEqual(rows.map((x) => x.id).sort(), [ids.live, ids.mixed, ids.team].sort());
  assert.equal(await count('rules', 'WHERE org_id = $1', [ids.live]), 2);
  assert.equal(await count('rules'), 2, 'rules of reclaimed orgs are gone (org cascade + user-scoped delete)');
  assert.equal(await count('devices'), 1);
});

test('rejects a bad retention value', async () => {
  const r = await run([], { PERSONAL_ORG_RETENTION_DAYS: '0' });
  assert.equal(r.code, 1);
});
