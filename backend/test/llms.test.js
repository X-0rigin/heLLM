// LLM control API: validation of platforms, edits, safe redirects, per-platform
// activity, role gates and tenant isolation.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { db, resetDb, startApp } = require('./helpers');
const { signToken } = require('../src/services/tokens');

let api, tok, empTok, otherTok, orgId, other, ids = {};
const call = async (method, path, body, t = tok) => {
  const r = await fetch(api.baseUrl + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
};

before(async () => {
  await resetDb();
  api = await startApp();
  await db.withTransaction(async (c) => {
    orgId = (await c.query(`INSERT INTO organisations (name) VALUES ('L') RETURNING id`)).rows[0].id;
    other = (await c.query(`INSERT INTO organisations (name) VALUES ('Other') RETURNING id`)).rows[0].id;
    const adm = (await c.query(`INSERT INTO users (email, password, role, org_id) VALUES ('a@l.test','x','admin',$1) RETURNING id`, [orgId])).rows[0].id;
    const emp = (await c.query(`INSERT INTO users (email, password, role, org_id) VALUES ('e@l.test','x','employee',$1) RETURNING id`, [orgId])).rows[0].id;
    const oadm = (await c.query(`INSERT INTO users (email, password, role, org_id) VALUES ('a@o2.test','x','admin',$1) RETURNING id`, [other])).rows[0].id;
    await c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1,$3,'owner'), ($2,$3,'employee'), ($4,$5,'owner')`, [adm, emp, orgId, oadm, other]);
    ids.claude = (await c.query(`INSERT INTO llms (org_id, name, domain, status) VALUES ($1,'Claude','claude.ai','allowed') RETURNING id`, [orgId])).rows[0].id;
    ids.google = (await c.query(`INSERT INTO llms (org_id, name, domain, status) VALUES ($1,'Google','google.com','allowed') RETURNING id`, [orgId])).rows[0].id;
    ids.gemini = (await c.query(`INSERT INTO llms (org_id, name, domain, status) VALUES ($1,'Gemini','gemini.google.com','allowed') RETURNING id`, [orgId])).rows[0].id;
    ids.foreign = (await c.query(`INSERT INTO llms (org_id, name, domain, status) VALUES ($1,'Claude','claude.ai','allowed') RETURNING id`, [other])).rows[0].id;
    const v = (url, at = 'NOW()', org = orgId) => c.query(`INSERT INTO violations (org_id, keyword, action, url, created_at) VALUES ($1,'k','warn',$2, ${at})`, [org, url]);
    await v('https://claude.ai/chat/1');
    await v('https://www.claude.ai/chat/2');
    await v('https://claude.ai/chat/old', "NOW() - INTERVAL '30 days'");
    await v('https://evil.test/?next=claude.ai');
    await v('https://gemini.google.com/app');
    await v('https://mail.google.com/x');
    await v('https://claude.ai/foreign', 'NOW()', other);
    tok = signToken({ userId: adm, email: 'a@l.test', orgId, role: 'owner' });
    empTok = signToken({ userId: emp, email: 'e@l.test', orgId, role: 'employee' });
    otherTok = signToken({ userId: oadm, email: 'a@o2.test', orgId: other, role: 'owner' });
  });
});
after(async () => { await api.close(); await db.pool.end(); });

test('activity counts 14 days per platform by host, most specific domain first', async () => {
  const r = await call('GET', '/api/llms/activity');
  assert.equal(r.status, 200);
  const by = Object.fromEntries(r.body.activity.map(a => [a.id, a]));
  assert.equal(by[ids.claude].violations_14d, 2, 'subdomain counts, a domain in the query string does not, 30 days ago is outside');
  assert.ok(by[ids.claude].last_violation_at);
  assert.equal(by[ids.gemini].violations_14d, 1);
  assert.equal(by[ids.google].violations_14d, 1, 'gemini.google.com is not also counted for google.com');
  assert.ok(!r.body.activity.some(a => a.id === ids.foreign));
  assert.equal((await call('GET', '/api/llms/activity', undefined, empTok)).status, 403);
});

test('create normalises the domain and validates every field', async () => {
  const r = await call('POST', '/api/llms', { name: ' Mistral ', domain: 'https://www.Chat.Mistral.ai/app', status: 'warn' });
  assert.equal(r.status, 201);
  assert.equal(r.body.llm.name, 'Mistral');
  assert.equal(r.body.llm.domain, 'chat.mistral.ai');
  assert.equal(r.body.llm.status, 'warn');
  assert.equal(r.body.llm.org_id, orgId);
  ids.mistral = r.body.llm.id;

  assert.equal((await call('POST', '/api/llms', { name: 'Dup', domain: 'chat.mistral.ai' })).status, 409);
  assert.equal((await call('POST', '/api/llms', { name: 'X', domain: 'not a domain' })).status, 400);
  assert.equal((await call('POST', '/api/llms', { name: '', domain: 'x.ai' })).status, 400);
  assert.equal((await call('POST', '/api/llms', { name: 'X', domain: 'x.ai', status: 'maybe' })).status, 400);
  assert.equal((await call('POST', '/api/llms', { name: 'X', domain: 'x.ai', status: 'blocked', action_on_block: 'redirect', redirect_to: 'javascript:alert(1)' })).status, 400);
  assert.equal((await call('POST', '/api/llms', { name: 'X', domain: 'x.ai', action_on_block: 'redirect' })).status, 400, 'a redirect needs a target');
  assert.equal((await call('POST', '/api/llms', { name: 'X', domain: 'x.ai' }, empTok)).status, 403);
});

test('update edits name, domain and access; redirects stay safe and complete', async () => {
  let r = await call('PATCH', `/api/llms/${ids.mistral}`, { name: 'Le Chat', domain: 'chat.mistral.ai', status: 'blocked' });
  assert.equal(r.status, 200);
  assert.equal(r.body.llm.name, 'Le Chat');
  assert.equal(r.body.llm.status, 'blocked');

  r = await call('PATCH', `/api/llms/${ids.mistral}`, { action_on_block: 'redirect' });
  assert.equal(r.status, 400, 'redirect without a stored or given target');
  r = await call('PATCH', `/api/llms/${ids.mistral}`, { action_on_block: 'redirect', redirect_to: 'https://intranet.example/ai' });
  assert.equal(r.body.llm.redirect_to, 'https://intranet.example/ai');
  r = await call('PATCH', `/api/llms/${ids.mistral}`, { redirect_to: 'data:text/html,x' });
  assert.equal(r.status, 400);

  assert.equal((await call('PATCH', `/api/llms/${ids.mistral}`, { domain: 'claude.ai' })).status, 409);
  assert.equal((await call('PATCH', `/api/llms/${ids.mistral}`, {})).status, 400);
  assert.equal((await call('PATCH', `/api/llms/${ids.foreign}`, { status: 'blocked' })).status, 404);
  assert.equal((await call('PATCH', `/api/llms/${ids.claude}`, { status: 'blocked' }, otherTok)).status, 404);
  assert.equal((await call('PATCH', `/api/llms/${ids.claude}`, { status: 'blocked' }, empTok)).status, 403);
});
