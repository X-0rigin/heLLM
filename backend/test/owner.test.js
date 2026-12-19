// Owner-only views: who may see them (platform owners listed in
// PLATFORM_OWNER_EMAILS, nobody else, nobody when unset), what the stats count
// across organisations, that stats carry no personal data, and that sign-ups
// expose each workspace's account owner but never its other members.
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { db, resetDb, startApp } = require('./helpers');
const { signToken } = require('../src/services/tokens');

let api, ownerTok, adminTok, suspendedTok;

const get = async (path, t) => {
  const r = await fetch(api.baseUrl + path, { headers: { Authorization: `Bearer ${t}` } });
  return { status: r.status, body: await r.json() };
};

before(async () => {
  await resetDb();
  api = await startApp();
  await db.withTransaction(async (c) => {
    const team = (await c.query(`INSERT INTO organisations (name) VALUES ('Owner Co') RETURNING id`)).rows[0].id;
    const other = (await c.query(`INSERT INTO organisations (name) VALUES ('Customer') RETURNING id`)).rows[0].id;
    const user = async (email, org, extra = '') => (await c.query(
      `INSERT INTO users (email, password, role, org_id, can_access_console${extra ? ', status' : ''})
       VALUES ($1, 'x', 'admin', $2, true${extra ? `, '${extra}'` : ''}) RETURNING id`, [email, org])).rows[0].id;
    const owner = await user('owner@hellm.test', team);
    const admin = await user('admin@customer.test', other);
    const member = (await c.query(`INSERT INTO users (email, password, role, org_id, extension_seen_at) VALUES ('staff@customer.test','x','employee',$1, NOW()) RETURNING id`, [other])).rows[0].id;
    const suspended = await user('former@hellm.test', team, 'suspended');
    await c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1,$3,'owner'), ($2,$4,'owner'), ($5,$3,'owner'), ($6,$4,'employee')`, [owner, admin, team, other, suspended, member]);

    // Three anonymous installs: two today and running, one 40 days ago and idle.
    const install = async (n, createdAt, seenAt, version) => {
      const org = (await c.query(`INSERT INTO organisations (name, kind) VALUES ($1, 'personal') RETURNING id`, [`Personal ${n}`])).rows[0].id;
      const uid = (await c.query(
        `INSERT INTO users (email, role, org_id, auth_kind, extension_seen_at)
         VALUES ($1, 'admin', $2, 'device', ${seenAt}) RETURNING id`,
        [`device-${n}@anonymous.hellm.invalid`, org])).rows[0].id;
      await c.query(`INSERT INTO devices (device_id, user_id, created_at, extension_version) VALUES (gen_random_uuid(), $1, ${createdAt}, $2)`, [uid, version]);
    };
    await install(1, 'NOW()', 'NOW()', '2.6.0');
    await install(2, 'NOW()', "NOW() - INTERVAL '3 days'", '2.6.0');
    await install(3, "NOW() - INTERVAL '40 days'", 'NULL', '2.3.0');

    ownerTok = signToken({ userId: owner, email: 'owner@hellm.test', orgId: team, role: 'owner' });
    adminTok = signToken({ userId: admin, email: 'admin@customer.test', orgId: other, role: 'owner' });
    suspendedTok = signToken({ userId: suspended, email: 'former@hellm.test', orgId: team, role: 'owner' });
  });
});
afterEach(() => { delete process.env.PLATFORM_OWNER_EMAILS; });
after(async () => { await api.close(); await db.pool.end(); });

test('with no owners configured, the route does not exist for anyone', async () => {
  assert.equal((await get('/api/owner/stats', ownerTok)).status, 404);
  assert.equal((await get('/api/auth/me', ownerTok)).body.user.is_platform_owner, false);
});

test('customer admins and suspended owners get 404, not 403', async () => {
  process.env.PLATFORM_OWNER_EMAILS = 'owner@hellm.test, former@hellm.test';
  const r = await get('/api/owner/stats', adminTok);
  assert.equal(r.status, 404);
  assert.equal(r.body.code, 'not_found');
  assert.equal((await get('/api/auth/me', adminTok)).body.user.is_platform_owner, false);
  assert.ok((await get('/api/owner/stats', suspendedTok)).status >= 400, 'a suspended owner is refused');
});

test('owners see counts across all organisations, matched case-insensitively', async () => {
  process.env.PLATFORM_OWNER_EMAILS = ' Owner@HELLM.test ';
  assert.equal((await get('/api/auth/me', ownerTok)).body.user.is_platform_owner, true);
  const { status, body } = await get('/api/owner/stats', ownerTok);
  assert.equal(status, 200);
  assert.equal(body.totals.installs_total, 3);
  assert.equal(body.totals.installs_30d, 2);
  assert.equal(body.totals.active_1d, 2, 'one install plus the customer member checking in today');
  assert.equal(body.totals.active_7d, 3);
  assert.equal(body.totals.team_workspaces, 2);
  assert.equal(body.totals.personal_workspaces, 3);
  assert.equal(body.totals.accounts, 4, 'password accounts only, not anonymous devices');
  assert.equal(body.daily.length, 30);
  assert.equal(body.daily.at(-1).installs, 2, 'today');
  assert.equal(body.daily.reduce((n, d) => n + d.installs, 0), 2, 'the 40-day-old install is outside the window');
  assert.deepEqual(body.versions, [{ version: '2.6.0', browsers: 2 }], 'only browsers active in 30 days');
});

test('the response carries no emails, names or organisation details', async () => {
  process.env.PLATFORM_OWNER_EMAILS = 'owner@hellm.test';
  const { body } = await get('/api/owner/stats', ownerTok);
  const text = JSON.stringify(body);
  assert.ok(!text.includes('@'), 'no email addresses');
  assert.ok(!/Owner Co|Customer|Personal/.test(text), 'no organisation names');
});

test('sign-ups list team workspaces with their account owner, never other members', async () => {
  process.env.PLATFORM_OWNER_EMAILS = 'owner@hellm.test';
  assert.equal((await get('/api/owner/signups', adminTok)).status, 404, 'customer admins cannot see sign-ups');
  const { status, body } = await get('/api/owner/signups', ownerTok);
  assert.equal(status, 200);
  assert.equal(body.signups.length, 2, 'team workspaces only, not personal device workspaces');
  const customer = body.signups.find(s => s.name === 'Customer');
  assert.equal(customer.owner_email, 'admin@customer.test');
  assert.equal(customer.members, 2);
  assert.equal(customer.active_browsers_30d, 1);
  const text = JSON.stringify(body);
  assert.ok(!text.includes('staff@customer.test'), 'other members are never listed');
  assert.ok(!text.includes('anonymous.hellm.invalid'), 'device identities are never listed');
});
