const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { db, resetDb, startApp } = require('./helpers');
const { signToken } = require('../src/services/tokens');

let api, tok, orgId;
const call = (method, path, body) => fetch(api.baseUrl + path, {
  method,
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}`, 'X-Forwarded-For': '10.8.0.1' },
  body: body === undefined ? undefined : JSON.stringify(body),
});

before(async () => {
  await resetDb();
  api = await startApp();
  await db.withTransaction(async (c) => {
    orgId = (await c.query(`INSERT INTO organisations (name) VALUES ('M') RETURNING id`)).rows[0].id;
    const id = (await c.query(`INSERT INTO users (email, password, role, org_id) VALUES ('a@m.test','x','admin',$1) RETURNING id`, [orgId])).rows[0].id;
    await c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1,$2,'owner')`, [id, orgId]);
    tok = signToken({ userId: id, email: 'a@m.test', orgId, role: 'owner' });
  });
});
after(async () => { await api.close(); await db.pool.end(); });

test('new rules default to exact; contains is accepted; anything else is 400', async () => {
  let r = await (await call('POST', '/api/rules', { keyword: 'hell', action: 'warn' })).json();
  assert.equal(r.rule.match_mode, 'exact');
  r = await (await call('POST', '/api/rules', { keyword: 'pass', action: 'warn', match_mode: 'contains' })).json();
  assert.equal(r.rule.match_mode, 'contains');
  assert.equal((await call('POST', '/api/rules', { keyword: 'x', action: 'warn', match_mode: 'fuzzy' })).status, 400);
  const b = await (await call('POST', '/api/rules/batch', { keywords: ['one', 'two'], action: 'warn', match_mode: 'contains' })).json();
  assert.deepEqual(b.rules.map((x) => x.match_mode), ['contains', 'contains']);
  assert.equal((await call('POST', '/api/rules/batch', { keywords: ['y'], action: 'warn', match_mode: 'nope' })).status, 400);
});

test('PATCH changes the mode, and the policy carries it to the extension', async () => {
  const { rows: [rule] } = await db.query(`SELECT id FROM rules WHERE keyword = 'hell'`);
  const res = await call('PATCH', `/api/rules/${rule.id}`, { match_mode: 'contains' });
  assert.equal((await res.json()).rule.match_mode, 'contains');
  assert.equal((await call('PATCH', `/api/rules/${rule.id}`, { match_mode: 'bad' })).status, 400);
  const policy = await (await call('GET', '/api/policy')).json();
  assert.deepEqual(policy.rules.find((x) => x.keyword === 'hell').match_mode, 'contains');
  assert.ok(policy.rules.every((x) => ['exact', 'contains'].includes(x.match_mode)));
});

test('the column rejects unknown modes', async () => {
  await assert.rejects(db.query(`INSERT INTO rules (org_id, keyword, action, match_mode) VALUES ($1,'z','warn','fuzzy')`, [orgId]), (e) => e.code === '23514');
});
