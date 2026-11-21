const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { db, resetDb, startApp, count } = require('./helpers');

let api;
let ipCounter = 0;
const nextIp = () => `10.1.0.${++ipCounter}`;
const post = (path, body, ip = nextIp()) =>
  fetch(api.baseUrl + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
    body: JSON.stringify(body),
  });

before(async () => {
  await resetDb();
  api = await startApp();
});
after(async () => {
  await api.close();
  await db.pool.end();
});

test('signup creates organisation, owner user, owner membership and default policy in one transaction', async () => {
  const res = await post('/api/auth/signup', {
    name: 'Ada', email: 'Ada@Signup.test', company: 'Signup Co', password: 'password123',
  });
  const body = await res.json();
  assert.equal(res.status, 201, JSON.stringify(body));
  assert.equal(body.user.role, 'owner');

  assert.equal(body.token, undefined, 'no session token leaves signup; it goes through the handoff');
  assert.match(body.handoff_code, /^[A-Za-z0-9_-]{43}$/);
  const handoff = await post('/api/auth/handoff', { code: body.handoff_code });
  assert.equal(handoff.status, 200);
  const claims = jwt.decode((await handoff.json()).token);
  assert.equal(claims.sub, String(body.user.id));
  assert.equal(claims.id, body.user.id);
  assert.equal(claims.iss, 'hellm');
  // the `role` claim is the users.role mirror (owner → admin) for rolled-back code
  assert.equal(claims.role, 'admin');
  assert.equal(claims.auth_kind, 'password');

  const { rows: [m] } = await db.query(`SELECT role, org_id FROM memberships WHERE user_id = $1`, [body.user.id]);
  assert.equal(m.role, 'owner');
  assert.ok(await count('rules', 'WHERE org_id = $1', [m.org_id]) > 0);
  assert.equal(await count('settings', 'WHERE org_id = $1', [m.org_id]), 1);
  // users.role mirror
  assert.equal((await db.query(`SELECT role FROM users WHERE id = $1`, [body.user.id])).rows[0].role, 'admin');
});

test('signup rolls everything back when the seed fails', async () => {
  // Make the seed's settings insert fail by hiding the table for the duration.
  await db.query(`ALTER TABLE settings RENAME TO settings_broken`);
  try {
    const orgsBefore = await count('organisations');
    const res = await post('/api/auth/signup', {
      name: 'Bob', email: 'bob@signup.test', company: 'Fail Co', password: 'password123',
    });
    assert.equal(res.status, 500);
    assert.equal(await count('organisations'), orgsBefore);
    assert.equal(await count('users', `WHERE email = 'bob@signup.test'`), 0);
    assert.equal(await count('memberships'), 1);
  } finally {
    await db.query(`ALTER TABLE settings_broken RENAME TO settings`);
  }
});

test('signup refuses the reserved anonymous device domain', async () => {
  const res = await post('/api/auth/signup', {
    name: 'Eve', email: 'device-1234@anonymous.hellm.invalid', company: 'X', password: 'password123',
  });
  assert.equal(res.status, 400);
});

test('login rejects a device identity even when a password is supplied', async () => {
  const { rows: [org] } = await db.query(`SELECT id FROM organisations LIMIT 1`);
  const { rows: [dev] } = await db.query(
    `INSERT INTO users (email, org_id, auth_kind) VALUES ('device-zzzz@anonymous.hellm.invalid', $1, 'device') RETURNING id`, [org.id]
  );
  await db.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, 'owner')`, [dev.id, org.id]);
  const res = await post('/api/auth/login', { email: 'device-zzzz@anonymous.hellm.invalid', password: 'anything-at-all' });
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: 'Invalid credentials' });
  await db.query(`DELETE FROM users WHERE id = $1`, [dev.id]);
});

test('login issues a token whose role is the membership role and refuses inactive users', async () => {
  let res = await post('/api/auth/login', { email: 'ada@signup.test', password: 'password123', source: 'console' });
  const loginBody = await res.json();
  assert.equal(res.status, 200, JSON.stringify(loginBody));
  const claims = jwt.decode(loginBody.token);
  assert.equal(claims.role, 'admin', 'mirror value in the claim; /me reports owner');
  assert.equal(claims.sub, String(claims.id));

  await db.query(`UPDATE users SET status = 'inactive' WHERE email = 'ada@signup.test'`);
  res = await post('/api/auth/login', { email: 'ada@signup.test', password: 'password123' });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).code, 'user_inactive');
  await db.query(`UPDATE users SET status = 'active' WHERE email = 'ada@signup.test'`);
});

test('GET /api/auth/me reports the membership role', async () => {
  const { token } = await (await post('/api/auth/login', { email: 'ada@signup.test', password: 'password123' })).json();
  const res = await fetch(api.baseUrl + '/api/auth/me', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(res.status, 200);
  const { user } = await res.json();
  assert.equal(user.role, 'owner');
  assert.equal(user.org_name, 'Signup Co');
});

test('a signup handoff code works once, expires, and is refused for garbage or deactivated users', async () => {
  const res = await post('/api/auth/signup', { name: 'Hal', email: 'hal@handoff.test', company: 'Handoff Co', password: 'password123' });
  const { handoff_code: code, user } = await res.json();
  assert.equal((await post('/api/auth/handoff', { code })).status, 200);
  const again = await post('/api/auth/handoff', { code });
  assert.equal(again.status, 401, 'single use');
  assert.equal((await again.json()).code, 'handoff_invalid');
  assert.equal((await post('/api/auth/handoff', { code: 'x'.repeat(43) })).status, 401);
  assert.equal((await post('/api/auth/handoff', {})).status, 401);

  const { createHandoff } = require('../src/services/handoff');
  const fresh = await db.withTransaction((c) => createHandoff(c, user.id));
  await db.query(`UPDATE auth_handoffs SET expires_at = NOW() - INTERVAL '1 second' WHERE used_at IS NULL`);
  assert.equal((await post('/api/auth/handoff', { code: fresh })).status, 401, 'expired');

  const live = await db.withTransaction((c) => createHandoff(c, user.id));
  await db.query(`UPDATE users SET status = 'inactive' WHERE id = $1`, [user.id]);
  assert.equal((await post('/api/auth/handoff', { code: live })).status, 401, 'deactivated');
  const { rows } = await db.query('SELECT code_hash FROM auth_handoffs WHERE user_id = $1', [user.id]);
  assert.ok(rows.every(r => /^[0-9a-f]{64}$/.test(r.code_hash)), 'only hashes are stored');
});
