// A reported violation keeps the rule that triggered it, so the console can show
// its type and filter on it.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { db, resetDb, startApp } = require('./helpers');
const { signToken } = require('../src/services/tokens');

let api, tok, adminTok, ruleId;
const call = (method, path, body, t = tok) => fetch(api.baseUrl + path, {
  method,
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}`, 'X-Forwarded-For': '10.8.1.1' },
  body: body === undefined ? undefined : JSON.stringify(body),
});

before(async () => {
  await resetDb();
  api = await startApp();
  await db.withTransaction(async (c) => {
    const org = (await c.query(`INSERT INTO organisations (name) VALUES ('V') RETURNING id`)).rows[0].id;
    const emp = (await c.query(`INSERT INTO users (email, password, role, org_id) VALUES ('e@v.test','x','employee',$1) RETURNING id`, [org])).rows[0].id;
    const adm = (await c.query(`INSERT INTO users (email, password, role, org_id) VALUES ('a@v.test','x','admin',$1) RETURNING id`, [org])).rows[0].id;
    await c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1,$3,'employee'), ($2,$3,'owner')`, [emp, adm, org]);
    ruleId = (await c.query(`INSERT INTO rules (org_id, keyword, action, rule_type) VALUES ($1,'password','silent_log','keyword') RETURNING id`, [org])).rows[0].id;
    await c.query(`INSERT INTO rules (org_id, keyword, action, rule_type) VALUES ($1,'file_upload','hard_block','file')`, [org]);
    tok = signToken({ userId: emp, email: 'e@v.test', orgId: org, role: 'employee' });
    adminTok = signToken({ userId: adm, email: 'a@v.test', orgId: org, role: 'owner' });
  });
});
after(async () => { await api.close(); await db.pool.end(); });

test('a silent-log violation with rule_id is stored, linked, and listed with its type', async () => {
  const res = await call('POST', '/api/violations', { keyword: 'password', action: 'silent_log', rule_id: ruleId, url: 'https://claude.ai/c/1', snippet: 'my password' });
  assert.equal(res.status, 201);
  const list = await (await call('GET', '/api/violations?action=silent_log', undefined, adminTok)).json();
  assert.equal(list.total, 1);
  assert.equal(list.violations[0].rule_id, ruleId);
  assert.equal(list.violations[0].rule_type, 'keyword');
});

test('a file-upload violation resolves to the org file rule when no rule_id is sent', async () => {
  const res = await call('POST', '/api/violations', { keyword: 'file_upload', action: 'hard_block', url: 'https://claude.ai/c/1', snippet: 'File picker opened' });
  assert.equal(res.status, 201);
  const list = await (await call('GET', '/api/violations?rule_type=file', undefined, adminTok)).json();
  assert.equal(list.total, 1);
  assert.equal(list.violations[0].rule_type, 'file');
});
