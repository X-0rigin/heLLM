const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { db, resetDb, startApp, count } = require('./helpers');
const { logEvent } = require('../src/services/audit');

let api;
let ipCounter = 0;
const nextIp = () => `10.3.0.${++ipCounter}`;
const post = (path, body, token) =>
  fetch(api.baseUrl + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': nextIp(), 'User-Agent': 'audit-test/1', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });

let teamOrgId;
before(async () => {
  await resetDb();
  api = await startApp();
  await db.withTransaction(async (c) => {
    teamOrgId = (await c.query(`INSERT INTO organisations (name) VALUES ('Team') RETURNING id`)).rows[0].id;
    const id = (await c.query(
      `INSERT INTO users (email, password, role, org_id) VALUES ('a@team.test', $1, 'admin', $2) RETURNING id`,
      [await bcrypt.hash('password123', 10), teamOrgId]
    )).rows[0].id;
    await c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, 'owner')`, [id, teamOrgId]);
  });
});
after(async () => {
  await api.close();
  await db.pool.end();
});

test('audit_logs requires an org', async () => {
  await assert.rejects(
    db.query(`INSERT INTO audit_logs (event_type) VALUES ('x')`),
    (e) => e.code === '23502'
  );
  await assert.rejects(logEvent({ eventType: 'x' }), /orgId is required/);
});

test('device registration and claim leave audit rows without the raw device_id', async () => {
  const deviceId = crypto.randomUUID();
  const reg = await (await post('/api/devices/register', { device_id: deviceId })).json();
  const { rows: [r] } = await db.query(`SELECT * FROM audit_logs WHERE event_type = 'device.registered'`);
  assert.ok(r, 'device.registered row');
  assert.equal(r.org_id, reg.org.id);
  assert.equal(r.user_id, reg.user.id);
  assert.equal(r.resource_type, 'device');
  assert.equal(r.user_agent, 'audit-test/1');
  assert.ok(!JSON.stringify(r.details).includes(deviceId), 'raw device_id must never be audited');
  assert.equal(typeof r.details.device_row_id, 'number');

  const login = await (await post('/api/auth/login', { email: 'a@team.test', password: 'password123', device_id: deviceId }, reg.token)).json();
  assert.equal(login.device.claimed, true);
  const { rows: [c] } = await db.query(`SELECT * FROM audit_logs WHERE event_type = 'device.claimed'`);
  assert.ok(c, 'device.claimed row');
  assert.equal(c.org_id, teamOrgId);
  assert.equal(c.details.from_user_id, reg.user.id);
  assert.ok(!JSON.stringify(c.details).includes(deviceId));
});

test('a failed registration leaves no audit row (same transaction)', async () => {
  const before = await count('audit_logs');
  await db.query(`ALTER TABLE settings RENAME TO settings_broken`);
  try {
    const res = await post('/api/devices/register', { device_id: crypto.randomUUID() });
    assert.equal(res.status, 500);
  } finally {
    await db.query(`ALTER TABLE settings_broken RENAME TO settings`);
  }
  assert.equal(await count('audit_logs'), before);
});

test('an unparseable client address never fails the audited write; a port suffix is stripped', async () => {
  const call = (ip) => fetch(api.baseUrl + '/api/devices/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
    body: JSON.stringify({ device_id: crypto.randomUUID() }),
  });
  let res = await call('not-an-ip-at-all');
  assert.equal(res.status, 200, await res.text());
  let { rows } = await db.query(`SELECT ip_address FROM audit_logs ORDER BY id DESC LIMIT 1`);
  assert.equal(rows[0].ip_address, null);

  res = await call('203.0.113.9:51234');
  assert.equal(res.status, 200);
  ({ rows } = await db.query(`SELECT ip_address FROM audit_logs ORDER BY id DESC LIMIT 1`));
  assert.equal(rows[0].ip_address, '203.0.113.9');
});

test('pool-mode logEvent is failure tolerant', async () => {
  const original = db.query;
  db.query = async () => { throw new Error('down'); };
  try {
    await logEvent({ orgId: teamOrgId, eventType: 'test.event' });
  } finally {
    db.query = original;
  }
  await logEvent({ orgId: teamOrgId, eventType: 'test.event', details: { ok: true } });
  assert.equal(await count('audit_logs', `WHERE event_type = 'test.event'`), 1);
});
