// requireAuth reads memberships per request (users.role fallback until 028) and
// requireRole treats `owner` as admin only for a team org and a password identity.
// /api/users is an admin-gated route; /api/llms is auth-only.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { db, resetDb, startApp } = require('./helpers');
const { signToken } = require('../src/services/tokens');

let api;
const ids = {};

// Pre-cutover token shape: `id`, no `sub`, no issuer, role snapshot from login.
const legacyToken = (userId, orgId, role) =>
  jwt.sign({ id: userId, email: 'x', role, org_id: orgId, can_access_console: true }, process.env.JWT_SECRET, { expiresIn: '1h' });

const get = (path, token) => fetch(api.baseUrl + path, { headers: { Authorization: `Bearer ${token}` } });

before(async () => {
  await resetDb();
  api = await startApp();
  await db.withTransaction(async (c) => {
    const org = async (name, kind) =>
      (await c.query(`INSERT INTO organisations (name, kind) VALUES ($1, $2) RETURNING id`, [name, kind])).rows[0].id;
    const user = async (email, role, orgId, status = 'active') =>
      (await c.query(
        `INSERT INTO users (email, password, role, org_id, status) VALUES ($1, 'x', $2, $3, $4) RETURNING id`,
        [email, role, orgId, status]
      )).rows[0].id;
    const member = (userId, orgId, role) =>
      c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, $3)`, [userId, orgId, role]);

    ids.team     = await org('Team', 'team');
    ids.team2    = await org('Team 2', 'team');
    ids.personal = await org('Personal', 'personal');

    ids.promoted = await user('promoted@t.test', 'employee', ids.team);  // users.role stale, membership admin
    await member(ids.promoted, ids.team, 'admin');
    ids.demoted  = await user('demoted@t.test', 'admin', ids.team);      // users.role stale, membership employee
    await member(ids.demoted, ids.team, 'employee');
    ids.fallback = await user('fallback@t.test', 'admin', ids.team);     // no membership row at all
    ids.owner    = await user('owner@t.test', 'admin', ids.team);
    await member(ids.owner, ids.team, 'owner');
    ids.inactive = await user('inactive@t.test', 'admin', ids.team, 'inactive');
    await member(ids.inactive, ids.team, 'admin');
    ids.pOwner   = await user('powner@p.test', 'admin', ids.personal);   // owner of a personal org
    await member(ids.pOwner, ids.personal, 'owner');
  });
});
after(async () => {
  await api.close();
  await db.pool.end();
});

test('role comes from memberships, not from the token: stale employee claim with admin membership passes', async () => {
  const res = await get('/api/users', legacyToken(ids.promoted, ids.team, 'employee'));
  assert.equal(res.status, 200);
});

test('role comes from memberships, not from the token: stale admin claim with employee membership is 403', async () => {
  const res = await get('/api/users', legacyToken(ids.demoted, ids.team, 'admin'));
  assert.equal(res.status, 403);
  assert.equal((await res.json()).code, 'forbidden');
  // auth-only routes still work for them
  assert.equal((await get('/api/llms', legacyToken(ids.demoted, ids.team, 'admin'))).status, 200);
});

test('falls back to users.role when no membership row exists (until 028)', async () => {
  const res = await get('/api/users', legacyToken(ids.fallback, ids.team, 'employee'));
  assert.equal(res.status, 200);
});

test('new tokens with sub and issuer are accepted; legacy tokens without org_id resolve the active org', async () => {
  const fresh = signToken({ userId: ids.promoted, email: 'promoted@t.test', orgId: ids.team, role: 'admin' });
  assert.equal((await get('/api/users', fresh)).status, 200);
  const noOrg = jwt.sign({ id: ids.promoted, email: 'x', role: 'employee' }, process.env.JWT_SECRET, { expiresIn: '1h' });
  assert.equal((await get('/api/users', noOrg)).status, 200);
});

test('owner of a team org satisfies the admin gate', async () => {
  assert.equal((await get('/api/users', legacyToken(ids.owner, ids.team, 'admin'))).status, 200);
});

test('owner of a personal org never satisfies the admin gate', async () => {
  const res = await get('/api/users', legacyToken(ids.pOwner, ids.personal, 'admin'));
  assert.equal(res.status, 403);
  assert.equal((await get('/api/llms', legacyToken(ids.pOwner, ids.personal, 'admin'))).status, 200);
});

test('inactive user is denied with code user_inactive; 401 by default, 403 behind the flag', async () => {
  const token = legacyToken(ids.inactive, ids.team, 'admin');
  let res = await get('/api/llms', token);
  assert.equal(res.status, 401);
  assert.equal((await res.json()).code, 'user_inactive');

  process.env.AUTH_IDENTITY_DENIAL_403 = 'true';
  try {
    res = await get('/api/llms', token);
    assert.equal(res.status, 403);
    assert.equal((await res.json()).code, 'user_inactive');
  } finally {
    delete process.env.AUTH_IDENTITY_DENIAL_403;
  }
});

test('a token naming an org the user does not belong to is refused with membership_revoked', async () => {
  const res = await get('/api/llms', legacyToken(ids.promoted, ids.team2, 'admin'));
  assert.equal(res.status, 401);
  assert.equal((await res.json()).code, 'membership_revoked');
});

test('deleted user and malformed tokens carry codes', async () => {
  let res = await get('/api/llms', legacyToken(999999, ids.team, 'admin'));
  assert.equal(res.status, 401);
  assert.equal((await res.json()).code, 'user_not_found');

  res = await get('/api/llms', 'garbage');
  assert.equal(res.status, 401);
  assert.equal((await res.json()).code, 'token_invalid');

  res = await fetch(api.baseUrl + '/api/llms');
  assert.equal(res.status, 401);
  assert.equal((await res.json()).code, 'token_missing');
});

test('a role change takes effect on the next request without a new token', async () => {
  const token = legacyToken(ids.promoted, ids.team, 'admin');
  assert.equal((await get('/api/users', token)).status, 200);
  await db.query(`UPDATE memberships SET role = 'employee' WHERE user_id = $1`, [ids.promoted]);
  assert.equal((await get('/api/users', token)).status, 403);
  await db.query(`UPDATE memberships SET role = 'admin' WHERE user_id = $1`, [ids.promoted]);
});
