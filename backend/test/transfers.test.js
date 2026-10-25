const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { db, resetDb, startApp, count } = require('./helpers');
const { signToken } = require('../src/services/tokens');

let api;
const ids = {};
let tokA, tokB;
let contextId;

const post = (path, body, token) =>
  fetch(api.baseUrl + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Forwarded-For': '10.5.0.1' },
    body: JSON.stringify(body),
  });

before(async () => {
  await resetDb();
  api = await startApp();
  await db.withTransaction(async (c) => {
    ids.orgA = (await c.query(`INSERT INTO organisations (name) VALUES ('A') RETURNING id`)).rows[0].id;
    ids.orgB = (await c.query(`INSERT INTO organisations (name) VALUES ('B') RETURNING id`)).rows[0].id;
    ids.a = (await c.query(`INSERT INTO users (email, password, role, org_id) VALUES ('a@a.test', 'x', 'employee', $1) RETURNING id`, [ids.orgA])).rows[0].id;
    ids.b = (await c.query(`INSERT INTO users (email, password, role, org_id) VALUES ('b@b.test', 'x', 'employee', $1) RETURNING id`, [ids.orgB])).rows[0].id;
    await c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, 'employee'), ($3, $4, 'employee')`, [ids.a, ids.orgA, ids.b, ids.orgB]);
    contextId = (await c.query(
      `INSERT INTO contexts (org_id, user_id, source_platform, raw_content) VALUES ($1, $2, 'claude', '{}') RETURNING id`, [ids.orgA, ids.a]
    )).rows[0].id;
    await c.query(`INSERT INTO carry_access (org_id, enabled, scope) VALUES ($1, true, 'all'), ($2, true, 'all')`, [ids.orgA, ids.orgB]);
  });
  tokA = signToken({ userId: ids.a, email: 'a@a.test', orgId: ids.orgA, role: 'employee' });
  tokB = signToken({ userId: ids.b, email: 'b@b.test', orgId: ids.orgB, role: 'employee' });
});
after(async () => {
  await api.close();
  await db.pool.end();
});

test('POST /api/transfers records a transfer for an own-org context and audits it', async () => {
  const res = await post('/api/transfers', { context_id: contextId, source_platform: 'claude', target_platform: 'chatgpt' }, tokA);
  const body = await res.json();
  assert.equal(res.status, 201, JSON.stringify(body));
  assert.equal(body.status, 'success', 'API default is success');
  assert.equal(body.org_id, ids.orgA);
  assert.equal(body.user_id, ids.a);
  assert.equal(await count('audit_logs', `WHERE event_type = 'transfer.created' AND resource_id = $1`, [body.id]), 1);
});

test('a foreign-org context is 404, not 403, and nothing is written', async () => {
  const before = await count('transfers');
  const res = await post('/api/transfers', { context_id: contextId, source_platform: 'claude', target_platform: 'chatgpt' }, tokB);
  assert.equal(res.status, 404);
  assert.equal(await count('transfers'), before);
  assert.equal((await post('/api/transfers', { context_id: crypto.randomUUID(), source_platform: 'claude', target_platform: 'chatgpt' }, tokA)).status, 404);
});

test('validation of status, platforms and context_id', async () => {
  assert.equal((await post('/api/transfers', { context_id: contextId, source_platform: 'claude', target_platform: 'chatgpt', status: 'weird' }, tokA)).status, 400);
  assert.equal((await post('/api/transfers', { context_id: 'nope', source_platform: 'claude', target_platform: 'chatgpt' }, tokA)).status, 400);
  assert.equal((await post('/api/transfers', { context_id: contextId, source_platform: '', target_platform: 'chatgpt' }, tokA)).status, 400);
  const ok = await post('/api/transfers', { context_id: contextId, source_platform: 'claude', target_platform: 'gemini', status: 'failed', error_message: 'paste blocked' }, tokA);
  assert.equal(ok.status, 201);
});

test('migration 027: DB default is pending, CHECK enforced, cascade from context, SET NULL from user', async () => {
  const { rows: [t] } = await db.query(
    `INSERT INTO transfers (org_id, user_id, context_id, source_platform, target_platform) VALUES ($1, $2, $3, 'a', 'b') RETURNING status`,
    [ids.orgA, ids.a, contextId]
  );
  assert.equal(t.status, 'pending');
  await assert.rejects(
    db.query(`INSERT INTO transfers (org_id, context_id, source_platform, target_platform, status) VALUES ($1, $2, 'a', 'b', 'nope')`, [ids.orgA, contextId]),
    (e) => e.code === '23514'
  );
  await db.query(`DELETE FROM users WHERE id = $1`, [ids.a]);
  assert.equal(await count('transfers', 'WHERE user_id IS NULL'), await count('transfers'));
  await db.query(`DELETE FROM contexts WHERE id = $1`, [contextId]);
  assert.equal(await count('transfers'), 0);
});
