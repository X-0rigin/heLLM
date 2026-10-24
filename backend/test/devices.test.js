// Device registration and the claim step (docs/SCHEMA-MAPPING.md §3.2), including
// the three security properties: register never mints a token for a claimed
// device, a claim needs the current device token as proof of possession, and an
// owner of a personal workspace never satisfies the admin gate.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { db, resetDb, startApp, count } = require('./helpers');
const { signToken } = require('../src/services/tokens');
const { seedOrg } = require('../src/services/seedOrg');

let api;
let ipCounter = 0;
const nextIp = () => `10.2.0.${++ipCounter}`;

const post = (path, body, { ip = nextIp(), token } = {}) =>
  fetch(api.baseUrl + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': ip,
      'User-Agent': 'test-agent/1.0',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
const get = (path, token) => fetch(api.baseUrl + path, { headers: { Authorization: `Bearer ${token}` } });
const register = (device_id, opts) => post('/api/devices/register', { device_id, extension_version: '2.3.0' }, opts);

// A team org with a password admin for the claim tests.
let teamOrgId, adminId, otherId;

before(async () => {
  await resetDb();
  api = await startApp();
  await db.withTransaction(async (c) => {
    teamOrgId = (await c.query(`INSERT INTO organisations (name) VALUES ('Team') RETURNING id`)).rows[0].id;
    const hash = await bcrypt.hash('password123', 10);
    adminId = (await c.query(
      `INSERT INTO users (email, password, role, org_id, can_access_console) VALUES ('admin@team.test', $1, 'admin', $2, true) RETURNING id`,
      [hash, teamOrgId]
    )).rows[0].id;
    await c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, 'owner')`, [adminId, teamOrgId]);
    otherId = (await c.query(
      `INSERT INTO users (email, password, role, org_id) VALUES ('other@team.test', $1, 'employee', $2) RETURNING id`,
      [hash, teamOrgId]
    )).rows[0].id;
    await c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, 'employee')`, [otherId, teamOrgId]);
    await seedOrg(teamOrgId, { orgName: 'Team', client: c });
    await c.query(`INSERT INTO rules (org_id, keyword, action, scope) VALUES ($1, 'TEAM-ONLY-KEYWORD', 'warn', 'org')`, [teamOrgId]);
  });
});
after(async () => {
  await api.close();
  await db.pool.end();
});

const deviceA = crypto.randomUUID();
let firstToken, deviceUserId, personalOrgId, deviceRowId;

test('rejects a malformed device_id', async () => {
  const res = await register('not-a-uuid');
  assert.equal(res.status, 400);
  assert.equal((await res.json()).code, 'invalid_device_id');
});

test('first registration provisions user, personal org, owner membership, device and seed in one transaction', async () => {
  const orgsBefore = await count('organisations');
  const res = await register(deviceA);
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.created, true);
  assert.match(body.user.email, /^device-[0-9a-f]{16}@anonymous\.hellm\.invalid$/);
  assert.ok(!body.user.email.includes(deviceA.slice(0, 8)), 'synthetic email must not embed the device_id');
  assert.equal(body.org.kind, 'personal');
  assert.equal(body.org.plan, 'free');
  assert.equal(body.org.role, 'owner');

  firstToken = body.token;
  deviceUserId = body.user.id;
  personalOrgId = body.org.id;
  const claims = jwt.decode(firstToken);
  assert.equal(claims.auth_kind, 'device');
  assert.equal(claims.role, 'employee', 'device tokens never carry an admin-capable legacy role claim');
  assert.equal(claims.sub, String(deviceUserId));
  assert.ok(Number.isInteger(claims.did));
  deviceRowId = claims.did;
  // 1-day TTL for device tokens
  assert.ok(claims.exp - claims.iat <= 24 * 3600 && claims.exp - claims.iat > 23 * 3600);

  assert.equal(await count('organisations'), orgsBefore + 1);
  const { rows: [u] } = await db.query(`SELECT * FROM users WHERE id = $1`, [deviceUserId]);
  assert.equal(u.auth_kind, 'device');
  assert.equal(u.password, null);
  assert.equal(u.role, 'employee');
  assert.equal(u.can_access_console, false);
  const { rows: [m] } = await db.query(`SELECT role FROM memberships WHERE user_id = $1 AND org_id = $2`, [deviceUserId, personalOrgId]);
  assert.equal(m.role, 'owner');
  const { rows: [d] } = await db.query(`SELECT * FROM devices WHERE device_id = $1`, [deviceA]);
  assert.equal(d.user_id, deviceUserId);
  assert.equal(d.extension_version, '2.3.0');
  assert.equal(d.user_agent, 'test-agent/1.0');
  // seeded policy
  assert.ok(await count('rules', 'WHERE org_id = $1', [personalOrgId]) > 0);
  assert.ok(await count('llms', 'WHERE org_id = $1', [personalOrgId]) > 0);
  assert.equal(await count('settings', 'WHERE org_id = $1', [personalOrgId]), 1);
});

test('the device token fetches a real policy for the personal workspace', async () => {
  const res = await get('/api/policy', firstToken);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.rules.length > 0, 'never an empty policy');
});

test('SECURITY: owner of a personal org never satisfies the admin gate', async () => {
  for (const path of ['/api/users', '/api/rules', '/api/settings', '/api/dashboard']) {
    const res = await get(path, firstToken);
    assert.equal(res.status, 403, path);
    assert.equal((await res.json()).code, 'forbidden');
  }
  // and cannot send invite email
  const res = await post('/api/users', { email: 'victim@example.com' }, { token: firstToken });
  assert.equal(res.status, 403);
});

test('re-registering the same device is idempotent and returns a fresh token', async () => {
  const usersBefore = await count('users');
  const res = await register(deviceA);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.created, false);
  assert.equal(body.user.id, deviceUserId);
  assert.equal(await count('users'), usersBefore);
  assert.equal(await count('devices', 'WHERE device_id = $1', [deviceA]), 1);
});

test('concurrent first registrations of one device create exactly one identity', async () => {
  const id = crypto.randomUUID();
  const ip = nextIp();
  const results = await Promise.all([1, 2, 3].map(() => register(id, { ip })));
  for (const r of results) assert.equal(r.status, 200);
  const bodies = await Promise.all(results.map((r) => r.json()));
  assert.equal(bodies.filter((b) => b.created).length, 1);
  assert.equal(new Set(bodies.map((b) => b.user.id)).size, 1);
  assert.equal(await count('devices', 'WHERE device_id = $1', [id]), 1);
});

test('SECURITY: a claim requires the current device token as proof of possession', async () => {
  // No device token at all → refused, device untouched
  let res = await post('/api/auth/login', { email: 'admin@team.test', password: 'password123', device_id: deviceA });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).code, 'device_token_required');
  assert.equal((await db.query(`SELECT user_id FROM devices WHERE device_id = $1`, [deviceA])).rows[0].user_id, deviceUserId);

  // A token for a different subject (another device's user) → refused
  const otherDevice = crypto.randomUUID();
  const otherTok = (await (await register(otherDevice)).json()).token;
  res = await post('/api/auth/login', { email: 'admin@team.test', password: 'password123', device_id: deviceA }, { token: otherTok });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).code, 'device_not_held');
  assert.equal((await db.query(`SELECT user_id FROM devices WHERE device_id = $1`, [deviceA])).rows[0].user_id, deviceUserId);

  // Wrong password with a valid device token → ordinary 401, no claim
  res = await post('/api/auth/login', { email: 'admin@team.test', password: 'nope', device_id: deviceA }, { token: firstToken });
  assert.equal(res.status, 401);
  assert.equal((await db.query(`SELECT user_id FROM devices WHERE device_id = $1`, [deviceA])).rows[0].user_id, deviceUserId);
});

let claimedToken;

test('a valid claim re-points the device to the org user and returns a token with did', async () => {
  const res = await post('/api/auth/login', { email: 'admin@team.test', password: 'password123', device_id: deviceA }, { token: firstToken });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.device.claimed, true);
  assert.equal(body.device.rotate_device_id, false);
  claimedToken = body.token;
  const claims = jwt.decode(claimedToken);
  assert.equal(claims.sub, String(adminId));
  assert.equal(claims.auth_kind, 'password');
  assert.equal(claims.did, deviceRowId);
  assert.equal((await db.query(`SELECT user_id FROM devices WHERE device_id = $1`, [deviceA])).rows[0].user_id, adminId);

  // the org user's token now syncs the TEAM policy
  const pol = await (await get('/api/policy', claimedToken)).json();
  assert.ok(pol.rules.some((r) => r.keyword === 'TEAM-ONLY-KEYWORD'), 'team policy, not the personal workspace');
  // the anonymous user and its personal org are left in place, but the anonymous
  // identity is deactivated (unreachable from now on; reclaimable by cleanup)
  const { rows: [anon] } = await db.query(`SELECT status FROM users WHERE id = $1`, [deviceUserId]);
  assert.equal(anon.status, 'inactive');
  assert.equal(await count('organisations', 'WHERE id = $1', [personalOrgId]), 1);
});

test('SECURITY: register never mints a token for a claimed device', async () => {
  const usersBefore = await count('users');
  const orgsBefore = await count('organisations');
  const res = await register(deviceA);
  assert.equal(res.status, 401);
  assert.equal((await res.json()).code, 'login_required');
  assert.equal(await count('users'), usersBefore, 'no provisioning side effects');
  assert.equal(await count('organisations'), orgsBefore);
  assert.equal((await db.query(`SELECT user_id FROM devices WHERE device_id = $1`, [deviceA])).rows[0].user_id, adminId);
});

test('the old anonymous device token is dead after the claim', async () => {
  const res = await get('/api/policy', firstToken);
  assert.equal(res.status, 401);
  assert.equal((await res.json()).code, 'user_inactive');
});

test('an EXPIRED device token still proves possession for a claim (signature-only check)', async () => {
  const id = crypto.randomUUID();
  const reg = await (await register(id)).json();
  const expired = jwt.sign(
    { ...jwt.decode(reg.token), exp: Math.floor(Date.now() / 1000) - 60 },
    process.env.JWT_SECRET
  );
  assert.equal((await get('/api/policy', expired)).status, 401, 'expired token grants nothing');
  const res = await post('/api/auth/login', { email: 'admin@team.test', password: 'password123', device_id: id }, { token: expired });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.device.claimed, true);
});

test('claiming an unknown device is 404 device_not_found', async () => {
  const res = await post('/api/auth/login', { email: 'admin@team.test', password: 'password123', device_id: crypto.randomUUID() }, { token: claimedToken });
  assert.equal(res.status, 404);
  assert.equal((await res.json()).code, 'device_not_found');
});

test('register validates extension_version', async () => {
  const res = await post('/api/devices/register', { device_id: crypto.randomUUID(), extension_version: 'x'.repeat(51) });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).code, 'invalid_extension_version');
});

test('a global hourly cap pauses first-sighting provisioning but not re-registration', async () => {
  const knownId = crypto.randomUUID();
  assert.equal((await register(knownId)).status, 200);
  process.env.PERSONAL_ORG_HOURLY_CAP = '1';
  try {
    const orgsBefore = await count('organisations');
    const res = await register(crypto.randomUUID());
    assert.equal(res.status, 503);
    assert.equal((await res.json()).code, 'provisioning_paused');
    assert.equal(res.headers.get('retry-after'), '3600');
    assert.equal(await count('organisations'), orgsBefore);
    // a known device still renews its token
    const again = await register(knownId);
    assert.equal(again.status, 200);
    assert.equal((await again.json()).created, false);
  } finally {
    delete process.env.PERSONAL_ORG_HOURLY_CAP;
  }
});

test('a second password user cannot take over a claimed device; the extension is told to rotate', async () => {
  const res = await post('/api/auth/login', { email: 'other@team.test', password: 'password123', device_id: deviceA }, { token: claimedToken });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.device.claimed, false);
  assert.equal(body.device.rotate_device_id, true);
  assert.equal(jwt.decode(body.token).did, undefined);
  assert.equal((await db.query(`SELECT user_id FROM devices WHERE device_id = $1`, [deviceA])).rows[0].user_id, adminId);
});

test('the same user re-logging in on their claimed device keeps the attribution', async () => {
  const res = await post('/api/auth/login', { email: 'admin@team.test', password: 'password123', device_id: deviceA }, { token: claimedToken });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.device.claimed, true);
  assert.equal(jwt.decode(body.token).did, deviceRowId);
});

test('revocation is enforced on the next request for a claimed device, and register answers 403', async () => {
  await db.query(`UPDATE devices SET revoked_at = NOW() WHERE device_id = $1`, [deviceA]);
  let res = await get('/api/policy', claimedToken);
  assert.equal(res.status, 401);
  assert.equal((await res.json()).code, 'device_revoked');

  res = await register(deviceA);
  assert.equal(res.status, 403);
  assert.equal((await res.json()).code, 'device_revoked');

  // a revoked device cannot be claimed either
  res = await post('/api/auth/login', { email: 'admin@team.test', password: 'password123', device_id: deviceA }, { token: claimedToken });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).code, 'device_revoked');
  await db.query(`UPDATE devices SET revoked_at = NULL WHERE device_id = $1`, [deviceA]);
});

test('an inactive device user gets a terminal 403 from register', async () => {
  const id = crypto.randomUUID();
  const b = await (await register(id)).json();
  await db.query(`UPDATE users SET status = 'inactive' WHERE id = $1`, [b.user.id]);
  const res = await register(id);
  assert.equal(res.status, 403);
  assert.equal((await res.json()).code, 'user_inactive');
});

test('register has its own per-IP rate limiter', async () => {
  const ip = nextIp();
  let last;
  for (let i = 0; i < 31; i++) last = await register(crypto.randomUUID(), { ip });
  assert.equal(last.status, 429);
});

test('a password token without did is unaffected by device checks, and a forged did is refused', async () => {
  const plain = signToken({ userId: adminId, email: 'admin@team.test', orgId: teamOrgId, role: 'owner' });
  assert.equal((await get('/api/users', plain)).status, 200);
  const forged = signToken({ userId: otherId, email: 'other@team.test', orgId: teamOrgId, role: 'employee', deviceRowId });
  const res = await get('/api/policy', forged);
  assert.equal(res.status, 401);
  assert.equal((await res.json()).code, 'login_required');
});
