// The Violations page API: range summary, list filters, single read, review
// status with a reviewer trail, and reviewer notes. Tenant isolation throughout.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { db, resetDb, startApp } = require('./helpers');
const { signToken } = require('../src/services/tokens');

let api, tok, empTok, otherTok, orgId, admId, ids = {};
const call = (method, path, body, t = tok) => fetch(api.baseUrl + path, {
  method,
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
  body: body === undefined ? undefined : JSON.stringify(body),
});
const json = async (method, path, body, t) => { const r = await call(method, path, body, t); return { status: r.status, body: await r.json() }; };

async function violation(org, { action = 'warn', keyword = 'hell', email = 'e@r.test', url = 'https://claude.ai/chat/1', at = 'NOW()', snippet = null, ruleId = null } = {}) {
  const { rows } = await db.query(
    `INSERT INTO violations (org_id, rule_id, keyword, action, url, user_email, snippet, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7, ${at}) RETURNING id`,
    [org, ruleId, keyword, action, url, email, snippet]);
  return rows[0].id;
}

before(async () => {
  await resetDb();
  api = await startApp();
  let other, ruleId;
  await db.withTransaction(async (c) => {
    orgId = (await c.query(`INSERT INTO organisations (name) VALUES ('R') RETURNING id`)).rows[0].id;
    other = (await c.query(`INSERT INTO organisations (name) VALUES ('Other') RETURNING id`)).rows[0].id;
    admId = (await c.query(`INSERT INTO users (email, password, role, org_id, name) VALUES ('a@r.test','x','admin',$1,'Ada Admin') RETURNING id`, [orgId])).rows[0].id;
    const emp = (await c.query(`INSERT INTO users (email, password, role, org_id, name) VALUES ('e@r.test','x','employee',$1,'Eve Employee') RETURNING id`, [orgId])).rows[0].id;
    const oadm = (await c.query(`INSERT INTO users (email, password, role, org_id) VALUES ('a@o.test','x','admin',$1) RETURNING id`, [other])).rows[0].id;
    await c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1,$3,'owner'), ($2,$3,'employee'), ($4,$5,'owner')`, [admId, emp, orgId, oadm, other]);
    ruleId = (await c.query(`INSERT INTO rules (org_id, keyword, action, rule_type, notify, match_mode) VALUES ($1,'hell','warn','keyword','admin','exact') RETURNING id`, [orgId])).rows[0].id;
    await c.query(`INSERT INTO llms (org_id, name, domain, status) VALUES ($1,'Claude','claude.ai','allowed'), ($1,'ChatGPT','chatgpt.com','allowed'), ($1,'Gemini','gemini.google.com','blocked')`, [orgId]);
    tok = signToken({ userId: admId, email: 'a@r.test', orgId, role: 'owner' });
    empTok = signToken({ userId: emp, email: 'e@r.test', orgId, role: 'employee' });
    otherTok = signToken({ userId: oadm, email: 'a@o.test', orgId: other, role: 'owner' });
  });
  ids.warn = await violation(orgId, { ruleId, snippet: 'hell how are you' });
  ids.block = await violation(orgId, { action: 'hard_block', keyword: 'ssn', url: 'https://chatgpt.com/c/1', email: 'a@r.test' });
  ids.redact = await violation(orgId, { action: 'redact', keyword: 'daljeet' });
  ids.log = await violation(orgId, { action: 'silent_log', keyword: 'password' });
  ids.old = await violation(orgId, { at: "NOW() - INTERVAL '10 days'" });
  ids.ancient = await violation(orgId, { at: "NOW() - INTERVAL '40 days'" });
  ids.foreign = await violation(other, { action: 'hard_block', keyword: 'secret' });
});
after(async () => { await api.close(); await db.pool.end(); });

test('summary counts the range by action and status, with a daily or hourly trend', async () => {
  const d14 = await json('GET', '/api/violations/summary?range=14d&tz=UTC');
  assert.equal(d14.status, 200);
  assert.deepEqual(d14.body.counts, { total: 5, today: 4, open: 5, hard_block: 1, warn: 2, redact: 1, silent_log: 1 });
  assert.equal(d14.body.granularity, 'day');
  assert.equal(d14.body.series.length, 14);
  assert.equal(d14.body.series.at(-1).warn, 1);
  assert.deepEqual(d14.body.by_llm.map(r => [r.llm, r.count]), [['Claude', 4], ['ChatGPT', 1]]);
  assert.deepEqual(d14.body.monitored_llms, ['Claude', 'ChatGPT'], 'blocked LLMs are not listed as monitored');

  const today = await json('GET', '/api/violations/summary?range=today&tz=UTC');
  assert.equal(today.body.granularity, 'hour');
  assert.equal(today.body.series.length, 24);
  assert.equal(today.body.counts.total, 4);
  assert.match(today.body.series[0].date, /^\d{4}-\d\d-\d\dT00$/);

  assert.equal((await json('GET', '/api/violations/summary?range=30d&tz=UTC')).body.counts.total, 5, '40 days ago is outside 30 days');
  assert.equal((await call('GET', '/api/violations/summary?range=90d')).status, 400);
  assert.equal((await call('GET', '/api/violations/summary?tz=Not/AZone')).status, 400);
});

test('list filters by range, user, LLM and a search that covers users', async () => {
  const list = async (q) => (await json('GET', `/api/violations?${q}`)).body;
  assert.equal((await list('range=7d&tz=UTC')).total, 4);
  assert.equal((await list('range=30d&tz=UTC')).total, 5);
  assert.equal((await list('')).total, 6, 'no range means all time');
  assert.deepEqual((await list('user=A@R.TEST')).violations.map(v => v.id), [ids.block]);
  assert.deepEqual((await list('llm=chatgpt')).violations.map(v => v.id), [ids.block]);
  assert.equal((await list('search=Eve')).total, 5, 'search matches the user name');
  assert.equal((await call('GET', '/api/violations?range=1y')).status, 400);

  const row = (await list('range=today&tz=UTC')).violations.find(v => v.id === ids.warn);
  assert.equal(row.user_name, 'Eve Employee');
  assert.ok(row.user_id);
  assert.equal(row.rule_keyword, 'hell');
  assert.equal(row.match_mode, 'exact');
  assert.equal(row.notify, 'admin');
  assert.ok(!(await list('')).violations.some(v => v.id === ids.foreign), 'never another tenant');
});

test('single read is org-scoped', async () => {
  const one = await json('GET', `/api/violations/${ids.warn}`);
  assert.equal(one.status, 200);
  assert.equal(one.body.snippet, 'hell how are you');
  assert.equal((await call('GET', `/api/violations/${ids.foreign}`)).status, 404);
  assert.equal((await call('GET', '/api/violations/abc')).status, 400);
  assert.equal((await call('GET', `/api/violations/${ids.warn}`, undefined, empTok)).status, 403);
});

test('a status change records the reviewer; a note saves without touching status', async () => {
  let r = await json('PATCH', `/api/violations/${ids.warn}`, { status: 'resolved' });
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'resolved');
  assert.equal(r.body.reviewed_by_name, 'Ada Admin');
  assert.ok(r.body.reviewed_at);
  const reviewedAt = r.body.reviewed_at;

  r = await json('PATCH', `/api/violations/${ids.warn}`, { review_note: '  test traffic  ' });
  assert.equal(r.body.review_note, 'test traffic');
  assert.equal(r.body.status, 'resolved');
  assert.equal(r.body.reviewed_at, reviewedAt, 'a note alone is not a status review');

  r = await json('PATCH', `/api/violations/${ids.warn}`, { status: 'resolved' });
  assert.equal(r.body.reviewed_at, reviewedAt, 'an unchanged status keeps the original review time');

  r = await json('PATCH', `/api/violations/${ids.warn}`, { review_note: '' });
  assert.equal(r.body.review_note, null);

  assert.equal((await call('PATCH', `/api/violations/${ids.warn}`, {})).status, 400);
  assert.equal((await call('PATCH', `/api/violations/${ids.warn}`, { status: 'closed' })).status, 400);
  assert.equal((await call('PATCH', `/api/violations/${ids.warn}`, { review_note: 'x'.repeat(2001) })).status, 400);
  assert.equal((await call('PATCH', `/api/violations/${ids.warn}`, { review_note: 5 })).status, 400);
  assert.equal((await call('PATCH', `/api/violations/${ids.foreign}`, { status: 'resolved' })).status, 404);
  assert.equal((await call('PATCH', `/api/violations/${ids.warn}`, { status: 'open' }, empTok)).status, 403);
  assert.equal((await call('PATCH', `/api/violations/${ids.warn}`, { status: 'open' }, otherTok)).status, 404);
});

test('bulk status records reviewers, stays in the org, and validates ids', async () => {
  const r = await json('PATCH', '/api/violations/bulk-status', { ids: [ids.block, ids.redact, ids.foreign], status: 'dismissed' });
  assert.equal(r.body.updated, 2);
  const { rows } = await db.query('SELECT id, status, reviewed_by FROM violations WHERE id = ANY($1) ORDER BY id', [[ids.block, ids.redact, ids.foreign]]);
  assert.deepEqual(rows.map(x => [x.status, x.reviewed_by]), [['dismissed', admId], ['dismissed', admId], ['open', null]]);
  assert.equal((await call('PATCH', '/api/violations/bulk-status', { ids: ['1'], status: 'open' })).status, 400);

  const stats = (await json('GET', '/api/violations/stats?tz=UTC')).body;
  assert.equal(stats.open, 3, 'the sidebar badge counts what is still open');
});

test('an unlinked file-upload violation reads as a file rule, and filters as one', async () => {
  const id = await violation(orgId, { action: 'hard_block', keyword: 'file_upload', snippet: 'File paste attempted' });
  const one = await json('GET', `/api/violations/${id}`);
  assert.equal(one.body.rule_type, 'file');
  const files = await json('GET', '/api/violations?rule_type=file');
  assert.deepEqual(files.body.violations.map(v => v.id), [id]);
});
