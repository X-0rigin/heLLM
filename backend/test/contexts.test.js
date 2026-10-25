const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { db, resetDb, startApp, count } = require('./helpers');
const { signToken } = require('../src/services/tokens');

let api;
const ids = {};
let adminTok, memberTok, otherOrgTok, deviceTok;

const req = (method, path, body, token, extraHeaders = {}) =>
  fetch(api.baseUrl + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Forwarded-For': '10.4.0.1', ...extraHeaders },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const envelope = (over = {}) => ({
  source_platform: 'claude',
  raw_content: {
    version: '1.0', source_platform: 'claude', captured_at: '2026-10-24T10:00:00Z',
    conversation: [{ role: 'user', content: 'hello' }, { role: 'assistant', content: 'hi' }],
    metadata: {},
    ...over,
  },
});

before(async () => {
  await resetDb();
  api = await startApp();
  await db.withTransaction(async (c) => {
    ids.org  = (await c.query(`INSERT INTO organisations (name) VALUES ('A') RETURNING id`)).rows[0].id;
    ids.org2 = (await c.query(`INSERT INTO organisations (name) VALUES ('B') RETURNING id`)).rows[0].id;
    const user = async (email, role, orgId, authKind = 'password') =>
      (await c.query(
        `INSERT INTO users (email, password, role, org_id, auth_kind) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [email, authKind === 'device' ? null : 'x', role, orgId, authKind]
      )).rows[0].id;
    const member = (u, o, r) => c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, $3)`, [u, o, r]);
    ids.admin = await user('admin@a.test', 'admin', ids.org);   await member(ids.admin, ids.org, 'admin');
    ids.member = await user('m@a.test', 'employee', ids.org);   await member(ids.member, ids.org, 'employee');
    ids.other = await user('o@b.test', 'admin', ids.org2);      await member(ids.other, ids.org2, 'owner');
    ids.device = await user('device-aa@anonymous.hellm.invalid', 'employee', ids.org, 'device'); await member(ids.device, ids.org, 'employee');
    // Carry is admin-controlled and off by default for team orgs (029)
    await c.query(`INSERT INTO carry_access (org_id, enabled, scope) VALUES ($1, true, 'all'), ($2, true, 'all')`, [ids.org, ids.org2]);
  });
  adminTok    = signToken({ userId: ids.admin, email: 'admin@a.test', orgId: ids.org, role: 'admin' });
  memberTok   = signToken({ userId: ids.member, email: 'm@a.test', orgId: ids.org, role: 'employee' });
  otherOrgTok = signToken({ userId: ids.other, email: 'o@b.test', orgId: ids.org2, role: 'owner' });
  deviceTok   = signToken({ userId: ids.device, email: 'device-aa@anonymous.hellm.invalid', orgId: ids.org, role: 'employee', authKind: 'device' });
});
after(async () => {
  await api.close();
  await db.pool.end();
});

let created;

test('POST /api/contexts stores the envelope, scopes it to the token org, and audits it', async () => {
  const res = await req('POST', '/api/contexts', envelope(), memberTok);
  created = await res.json();
  assert.equal(res.status, 201, JSON.stringify(created));
  assert.match(created.id, /^[0-9a-f-]{36}$/);
  assert.equal(created.org_id, ids.org);
  assert.equal(created.user_id, ids.member);
  assert.equal(created.processed_content, null);
  assert.equal(created.raw_content.conversation.length, 2);
  assert.equal(await count('audit_logs', `WHERE event_type = 'context.created' AND resource_id = $1`, [created.id]), 1);
});

test('device identities can capture contexts into their workspace', async () => {
  const res = await req('POST', '/api/contexts', envelope({ source_platform: 'gemini' }), deviceTok);
  assert.equal(res.status, 201);
});

test('validation: platform enum and envelope shape', async () => {
  let res = await req('POST', '/api/contexts', { ...envelope(), source_platform: 'copilot' }, memberTok);
  assert.equal(res.status, 400);
  res = await req('POST', '/api/contexts', envelope({ conversation: [{ role: 'user' }] }), memberTok);
  assert.equal(res.status, 400);
  res = await req('POST', '/api/contexts', envelope({ metadata: 'nope' }), memberTok);
  assert.equal(res.status, 400);
  assert.equal(await count('contexts'), 2);
});

test('accepts a transcript far above the 64 KB global body limit', async () => {
  const big = 'x'.repeat(600 * 1024);
  const res = await req('POST', '/api/contexts', envelope({ conversation: [{ role: 'user', content: big }] }), memberTok);
  assert.equal(res.status, 201);
  // and the global limit still protects other routes
  const other = await req('POST', '/api/violations', { keyword: big, action: 'warn' }, memberTok);
  assert.equal(other.status, 413);
});

test('GET /api/contexts/:id: author and admins read it; other members and other orgs get 404', async () => {
  assert.equal((await req('GET', `/api/contexts/${created.id}`, undefined, memberTok)).status, 200, 'author');
  assert.equal((await req('GET', `/api/contexts/${created.id}`, undefined, adminTok)).status, 200, 'org admin');
  assert.equal((await req('GET', `/api/contexts/${created.id}`, undefined, deviceTok)).status, 404, 'another member, same org');
  assert.equal((await req('GET', `/api/contexts/${created.id}`, undefined, otherOrgTok)).status, 404);
  assert.equal((await req('GET', `/api/contexts/${crypto.randomUUID()}`, undefined, memberTok)).status, 404);
  assert.equal((await req('GET', `/api/contexts/not-a-uuid`, undefined, memberTok)).status, 404);
});

test('GET /api/contexts is admin-gated and paginates by UTC cursor', async () => {
  assert.equal((await req('GET', '/api/contexts', undefined, memberTok)).status, 403);
  assert.equal((await req('GET', '/api/contexts', undefined, deviceTok)).status, 403);

  let res = await req('GET', '/api/contexts?limit=2', undefined, adminTok);
  assert.equal(res.status, 200);
  let body = await res.json();
  assert.equal(body.count, 2);
  assert.ok(new Date(body.contexts[0].created_at) >= new Date(body.contexts[1].created_at));

  const last = body.contexts[1];
  assert.match(last.cursor, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/, 'microsecond cursor');
  res = await req('GET', `/api/contexts?before=${encodeURIComponent(last.cursor)}`, undefined, adminTok);
  body = await res.json();
  assert.ok(body.contexts.every((c) => c.cursor < last.cursor));
  assert.ok(!body.contexts.some((c) => c.id === last.id));

  assert.equal((await req('GET', '/api/contexts?before=2026-10-24T10:00:00%2B02:00', undefined, adminTok)).status, 400);
  assert.equal((await req('GET', '/api/contexts?before=2026-10-24', undefined, adminTok)).status, 400);
  assert.equal((await req('GET', '/api/contexts?limit=0', undefined, adminTok)).status, 400);
  assert.equal((await req('GET', '/api/contexts?limit=101', undefined, adminTok)).status, 400);
  // other org sees nothing of ours
  body = await (await req('GET', '/api/contexts', undefined, otherOrgTok)).json();
  assert.equal(body.count, 0);
});

test('transcript bounds are enforced and anonymous callers never reach the large parser', async () => {
  const tooMany = Array.from({ length: 1001 }, () => ({ role: 'user', content: 'x' }));
  assert.equal((await req('POST', '/api/contexts', envelope({ conversation: tooMany }), memberTok)).status, 400);
  const tooBig = [{ role: 'user', content: 'x'.repeat(1024 * 1024 + 1) }];
  assert.equal((await req('POST', '/api/contexts', envelope({ conversation: tooBig }), memberTok)).status, 400);
  assert.equal((await req('POST', '/api/contexts', envelope({ metadata: { blob: 'm'.repeat(17 * 1024) } }), memberTok)).status, 400);

  // no token: refused before the 2 MB parser does any work
  const anon = await fetch(api.baseUrl + '/api/contexts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(envelope({ conversation: [{ role: 'user', content: 'y'.repeat(500 * 1024) }] })),
  });
  assert.equal(anon.status, 401);

  const malformed = await fetch(api.baseUrl + '/api/contexts', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberTok}` }, body: '{not json',
  });
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).code, 'malformed_json');
});

test('migration 026: a context survives its author (user_id → NULL)', async () => {
  const { rows: [u] } = await db.query(
    `INSERT INTO users (email, password, role, org_id) VALUES ('tmp@a.test', 'x', 'employee', $1) RETURNING id`, [ids.org]
  );
  const { rows: [c] } = await db.query(
    `INSERT INTO contexts (org_id, user_id, source_platform, raw_content) VALUES ($1, $2, 'claude', '{}') RETURNING id`, [ids.org, u.id]
  );
  await db.query(`DELETE FROM users WHERE id = $1`, [u.id]);
  const { rows: [after] } = await db.query(`SELECT user_id FROM contexts WHERE id = $1`, [c.id]);
  assert.equal(after.user_id, null);
  await assert.rejects(
    db.query(`INSERT INTO contexts (org_id, source_platform, raw_content) VALUES ($1, 'copilot', '{}')`, [ids.org]),
    (e) => e.code === '23514'
  );
});
