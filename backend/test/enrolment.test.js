const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { db, resetDb, startApp, count } = require('./helpers');
const { signToken } = require('../src/services/tokens');
const { hashKey } = require('../src/services/enrolmentKeys');

let api, adminTok, empTok, orgId, otherOrgId;
let ipN = 0;
const nextIp = () => `10.7.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}`;
const call = (method, path, body, token, ip = nextIp()) => fetch(api.baseUrl + path, {
  method,
  headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: body === undefined ? undefined : JSON.stringify(body),
});
const enrol = (enrolment_key, email, device_id = crypto.randomUUID(), token, ip) =>
  call('POST', '/api/auth/enrol', { enrolment_key, email, device_id }, token, ip);
const newKey = async (label = 'k') => (await (await call('POST', '/api/enrolment-keys', { label }, adminTok)).json());

before(async () => {
  await resetDb();
  api = await startApp();
  await db.withTransaction(async (c) => {
    orgId = (await c.query(`INSERT INTO organisations (name) VALUES ('Acme Test') RETURNING id`)).rows[0].id;
    otherOrgId = (await c.query(`INSERT INTO organisations (name) VALUES ('Other') RETURNING id`)).rows[0].id;
    const user = async (email, role, org, mrole, status = 'active') => {
      const id = (await c.query(`INSERT INTO users (email, password, role, org_id, status, can_access_console) VALUES ($1,'x',$2,$3,$4,$5) RETURNING id`,
        [email, role, org, status, role === 'admin'])).rows[0].id;
      await c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1,$2,$3)`, [id, org, mrole]);
      return id;
    };
    const admin = await user('admin@e.test', 'admin', orgId, 'owner');
    const emp = await user('emp@e.test', 'employee', orgId, 'employee');
    await user('emp2@e.test', 'employee', orgId, 'employee');
    await user('gone@e.test', 'employee', orgId, 'employee', 'inactive');
    await user('foreign@o.test', 'employee', otherOrgId, 'employee');
    adminTok = signToken({ userId: admin, email: 'admin@e.test', orgId, role: 'owner', canAccessConsole: true });
    empTok = signToken({ userId: emp, email: 'emp@e.test', orgId, role: 'employee' });
  });
});
after(async () => { await api.close(); await db.pool.end(); });

test('key routes are admin only', async () => {
  assert.equal((await call('GET', '/api/enrolment-keys', undefined, empTok)).status, 403);
  assert.equal((await call('POST', '/api/enrolment-keys', {}, empTok)).status, 403);
  assert.equal((await call('DELETE', '/api/enrolment-keys/1', undefined, empTok)).status, 403);
});

test('create returns the plaintext once, stores only its hash, audits; several keys may be active', async () => {
  const a = await newKey('rollout');
  const b = await newKey('rotation');
  assert.match(a.plaintext, /^hellm_ek_[0-9a-f]{64}$/);
  assert.equal(a.key.key_hash, undefined);
  const { rows: [row] } = await db.query(`SELECT key_hash FROM org_enrolment_keys WHERE id = $1`, [a.key.id]);
  assert.equal(row.key_hash, hashKey(a.plaintext));
  assert.notEqual(row.key_hash, a.plaintext);
  assert.equal(await count('audit_logs', `WHERE event_type = 'enrolment_key.created'`), 2);
  assert.equal((await enrol(a.plaintext, 'emp@e.test')).status, 200);
  assert.equal((await enrol(b.plaintext, 'emp@e.test')).status, 200);
});

test('the hash and plaintext never appear in the list', async () => {
  const k = await newKey('secret-check');
  const text = await (await call('GET', '/api/enrolment-keys', undefined, adminTok)).text();
  assert.ok(!text.includes('key_hash'));
  assert.ok(!text.includes(hashKey(k.plaintext)));
  assert.ok(!text.includes(k.plaintext));
  assert.ok(text.includes('secret-check'));
  const audits = await db.query(`SELECT details FROM audit_logs`);
  assert.ok(!JSON.stringify(audits.rows).includes(k.plaintext));
});

test('enrol success: enrolled token, /me reports auth_kind, no user created', async () => {
  const k = await newKey();
  const users = await count('users');
  const res = await enrol(k.plaintext, ' EMP@e.test ');
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.auth_kind, 'enrolled');
  assert.equal(body.org.name, 'Acme Test');
  const claims = jwt.decode(body.token);
  assert.equal(claims.auth_kind, 'enrolled');
  assert.equal(claims.ekid, k.key.id);
  assert.ok(claims.exp - claims.iat <= 24 * 3600);
  assert.equal(await count('users'), users);
  const { user } = await (await call('GET', '/api/auth/me', undefined, body.token)).json();
  assert.equal(user.auth_kind, 'enrolled');
  const pwd = await (await call('GET', '/api/auth/me', undefined, empTok)).json();
  assert.equal(pwd.user.auth_kind, 'password');
});

test('SECURITY: an enrolled session for an admin email passes no role gate and hides console access', async () => {
  const k = await newKey();
  const { token } = await (await enrol(k.plaintext, 'admin@e.test')).json();
  for (const p of ['/api/users', '/api/rules', '/api/settings', '/api/enrolment-keys', '/api/carry-access']) {
    assert.equal((await call('GET', p, undefined, token)).status, 403, p);
  }
  assert.equal(jwt.decode(token).role, 'employee');
  const { user } = await (await call('GET', '/api/auth/me', undefined, token)).json();
  assert.equal(user.can_access_console, false);
  assert.equal((await call('GET', '/api/policy', undefined, token)).status, 200);
  assert.equal((await call('PATCH', '/api/auth/me', { current_password: 'x', new_password: 'longenough1' }, token)).status, 400);
});

test('revoke: enrol refused, audited, existing tokens die, repeat revoke and foreign org are 404', async () => {
  const k = await newKey();
  const { token } = await (await enrol(k.plaintext, 'emp@e.test')).json();
  assert.equal((await call('GET', '/api/policy', undefined, token)).status, 200);
  assert.equal((await call('DELETE', `/api/enrolment-keys/${k.key.id}`, undefined, adminTok)).status, 200);
  assert.equal(await count('audit_logs', `WHERE event_type = 'enrolment_key.revoked' AND resource_id = $1`, [String(k.key.id)]), 1);

  const res = await enrol(k.plaintext, 'emp@e.test');
  assert.equal(res.status, 403);
  assert.equal((await res.json()).code, 'enrol_invalid_key');
  assert.ok(await count('audit_logs', `WHERE event_type = 'enrol.revoked_key'`) >= 1);

  const dead = await call('GET', '/api/policy', undefined, token);
  assert.equal(dead.status, 401);
  assert.equal((await dead.json()).code, 'enrolment_revoked');
  assert.equal((await call('DELETE', `/api/enrolment-keys/${k.key.id}`, undefined, adminTok)).status, 404);

  const { rows: [foreign] } = await db.query(`INSERT INTO org_enrolment_keys (org_id, key_hash) VALUES ($1, 'x') RETURNING id`, [otherOrgId]);
  assert.equal((await call('DELETE', `/api/enrolment-keys/${foreign.id}`, undefined, adminTok)).status, 404);
});

test('an unknown key is refused with the same answer as a revoked one', async () => {
  const res = await enrol('hellm_ek_nope', 'emp@e.test');
  assert.equal(res.status, 403);
  assert.equal((await res.json()).code, 'enrol_invalid_key');
});

test('unknown, inactive and other-org emails: 403 enrol_unknown_email, audited, no user created', async () => {
  const k = await newKey();
  const users = await count('users');
  for (const email of ['nobody@e.test', 'gone@e.test', 'foreign@o.test']) {
    const res = await enrol(k.plaintext, email);
    assert.equal(res.status, 403, email);
    assert.equal((await res.json()).code, 'enrol_unknown_email');
    assert.equal(await count('audit_logs', `WHERE event_type = 'enrol.unknown_email' AND details->>'email' = $1`, [email]), 1);
  }
  assert.equal(await count('users'), users);
});

const register = async (id) => (await call('POST', '/api/devices/register', { device_id: id })).json();

test('enrol with a device holding a personal org claims it in the same transaction', async () => {
  const k = await newKey();
  const id = crypto.randomUUID();
  const reg = await register(id);
  const res = await enrol(k.plaintext, 'emp@e.test', id, reg.token);
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.deepEqual(body.device, { claimed: true, rotate_device_id: false });
  const { rows: [d] } = await db.query(`SELECT id, user_id FROM devices WHERE device_id = $1`, [id]);
  assert.equal(d.user_id, body.user.id);
  assert.equal(jwt.decode(body.token).did, d.id);
  const { rows: [anon] } = await db.query(`SELECT status FROM users WHERE id = $1`, [reg.user.id]);
  assert.equal(anon.status, 'inactive');
  assert.ok(await count('audit_logs', `WHERE event_type = 'device.claimed' AND resource_id = $1`, [String(d.id)]) === 1);
  assert.equal((await call('POST', '/api/devices/register', { device_id: id })).status, 401, 'register answers login_required');
  // re-enrolling the same user on the same device needs no proof
  assert.equal((await enrol(k.plaintext, 'emp@e.test', id)).status, 200);
});

test('SECURITY: the key alone cannot take an anonymous device; a device held by another user is not re-pointed', async () => {
  const k = await newKey();
  const id = crypto.randomUUID();
  const reg = await register(id);
  let res = await enrol(k.plaintext, 'emp@e.test', id);
  assert.equal(res.status, 400);
  assert.equal((await res.json()).code, 'device_token_required');
  const other = await register(crypto.randomUUID());
  res = await enrol(k.plaintext, 'emp@e.test', id, other.token);
  assert.equal(res.status, 403);
  assert.equal((await res.json()).code, 'device_not_held');
  assert.equal((await db.query(`SELECT user_id FROM devices WHERE device_id = $1`, [id])).rows[0].user_id, reg.user.id);

  const held = crypto.randomUUID();
  await enrol(k.plaintext, 'emp@e.test', held);
  const body = await (await enrol(k.plaintext, 'emp2@e.test', held)).json();
  assert.deepEqual(body.device, { claimed: false, rotate_device_id: true });
  assert.equal(jwt.decode(body.token).did, undefined);
});

test('a revoked device cannot enrol', async () => {
  const k = await newKey();
  const id = crypto.randomUUID();
  await enrol(k.plaintext, 'emp@e.test', id);
  await db.query(`UPDATE devices SET revoked_at = NOW() WHERE device_id = $1`, [id]);
  const res = await enrol(k.plaintext, 'emp@e.test', id);
  assert.equal(res.status, 403);
  assert.equal((await res.json()).code, 'device_revoked');
});

test('validation', async () => {
  assert.equal((await call('POST', '/api/auth/enrol', { email: 'a@b.c', device_id: crypto.randomUUID() })).status, 400);
  assert.equal((await call('POST', '/api/auth/enrol', { enrolment_key: 'k', device_id: crypto.randomUUID() })).status, 400);
  assert.equal((await enrol('k', 'emp@e.test', 'not-a-uuid')).status, 400);
  assert.equal((await call('POST', '/api/enrolment-keys', { label: 'x'.repeat(101) }, adminTok)).status, 400);
});

test('rate limited per IP and per key', async () => {
  process.env.ENROL_IP_LIMIT = '3';
  try {
    const ip = '10.9.0.1';
    let last;
    for (let i = 0; i < 4; i++) last = await enrol(`hellm_ek_ip${i}`, 'emp@e.test', undefined, undefined, ip);
    assert.equal(last.status, 429);
    assert.equal((await enrol('hellm_ek_other', 'emp@e.test', undefined, undefined, '10.9.0.2')).status, 403, 'other clients unaffected');
  } finally { delete process.env.ENROL_IP_LIMIT; }

  process.env.ENROL_KEY_LIMIT = '3';
  try {
    let last;
    for (let i = 0; i < 4; i++) last = await enrol('hellm_ek_samekey', 'emp@e.test');
    assert.equal(last.status, 429, 'same key across different IPs');
    assert.equal((await enrol('hellm_ek_samekey2', 'emp@e.test')).status, 403, 'other keys unaffected');
  } finally { delete process.env.ENROL_KEY_LIMIT; }
});
