const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { db, resetDb, startApp } = require('./helpers');
const { signToken } = require('../src/services/tokens');

let api, tok, empTok, orgId, groupId, ids = {};
const call = (method, path, body, t = tok) => fetch(api.baseUrl + path, {
  method,
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}`, 'X-Forwarded-For': '10.8.2.1' },
  body: body === undefined ? undefined : JSON.stringify(body),
});
const keywords = (policy) => policy.rules.map((r) => r.keyword).sort();

before(async () => {
  await resetDb();
  api = await startApp();
  await db.withTransaction(async (c) => {
    orgId = (await c.query(`INSERT INTO organisations (name) VALUES ('E') RETURNING id`)).rows[0].id;
    const adm = (await c.query(`INSERT INTO users (email, password, role, org_id) VALUES ('a@e.test','x','admin',$1) RETURNING id`, [orgId])).rows[0].id;
    const emp = (await c.query(`INSERT INTO users (email, password, role, org_id) VALUES ('e@e.test','x','employee',$1) RETURNING id`, [orgId])).rows[0].id;
    await c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1,$3,'owner'), ($2,$3,'employee')`, [adm, emp, orgId]);
    groupId = (await c.query(`INSERT INTO groups (name, org_id) VALUES ('Eng', $1) RETURNING id`, [orgId])).rows[0].id;
    await c.query(`INSERT INTO user_groups (user_id, group_id) VALUES ($1,$2)`, [emp, groupId]);
    tok = signToken({ userId: adm, email: 'a@e.test', orgId, role: 'owner' });
    empTok = signToken({ userId: emp, email: 'e@e.test', orgId, role: 'employee' });
  });
  for (const k of ['alpha', 'beta', 'gamma']) {
    ids[k] = (await (await call('POST', '/api/rules', { keyword: k, action: 'warn' })).json()).rule.id;
  }
});
after(async () => { await api.close(); await db.pool.end(); });

test('rules start active; a rule can be created paused; bad values are 400', async () => {
  const { rows } = await db.query(`SELECT enabled FROM rules WHERE id = $1`, [ids.alpha]);
  assert.equal(rows[0].enabled, true);
  const r = await (await call('POST', '/api/rules', { keyword: 'delta', action: 'warn', enabled: false })).json();
  assert.equal(r.rule.enabled, false);
  ids.delta = r.rule.id;
  assert.equal((await call('POST', '/api/rules', { keyword: 'eps', action: 'warn', enabled: 'no' })).status, 400);
  assert.equal((await call('PATCH', `/api/rules/${ids.alpha}`, { enabled: 'no' })).status, 400);
});

test('paused rules are left out of the policy; resuming brings them back', async () => {
  assert.deepEqual(keywords(await (await call('GET', '/api/policy', undefined, empTok)).json()), ['alpha', 'beta', 'gamma']);
  await call('PATCH', `/api/rules/${ids.alpha}`, { enabled: false });
  assert.deepEqual(keywords(await (await call('GET', '/api/policy', undefined, empTok)).json()), ['beta', 'gamma']);
  await call('PATCH', `/api/rules/${ids.alpha}`, { enabled: true });
  assert.ok(keywords(await (await call('GET', '/api/policy', undefined, empTok)).json()).includes('alpha'));
});

test('bulk pause and resume; only the caller org; admin only', async () => {
  let res = await call('PATCH', '/api/rules/bulk', { ids: [ids.alpha, ids.beta, 999999], enabled: false });
  assert.deepEqual(await res.json(), { updated: 2 });
  const { rows } = await db.query(`SELECT keyword, enabled FROM rules WHERE org_id = $1 ORDER BY keyword`, [orgId]);
  assert.deepEqual(rows.map((r) => [r.keyword, r.enabled]), [['alpha', false], ['beta', false], ['delta', false], ['gamma', true]]);
  res = await call('PATCH', '/api/rules/bulk', { ids: [ids.alpha, ids.beta], enabled: true });
  assert.equal(res.status, 200);
  assert.equal((await call('PATCH', '/api/rules/bulk', { ids: [ids.alpha], enabled: false }, empTok)).status, 403);
  assert.equal((await call('PATCH', '/api/rules/bulk', { ids: [ids.alpha] })).status, 400);
  assert.equal((await call('PATCH', '/api/rules/bulk', { ids: [] , enabled: true })).status, 400);
});

test('bulk change scope moves rules and reaches group members only', async () => {
  const res = await call('PATCH', '/api/rules/bulk', { ids: [ids.gamma], scope: 'group', scope_id: groupId });
  assert.equal(res.status, 200);
  const { rows: [g] } = await db.query(`SELECT scope, scope_id FROM rules WHERE id = $1`, [ids.gamma]);
  assert.deepEqual(g, { scope: 'group', scope_id: groupId });
  assert.ok(keywords(await (await call('GET', '/api/policy', undefined, empTok)).json()).includes('gamma'), 'group member gets it');
  assert.ok(!keywords(await (await call('GET', '/api/policy')).json()).includes('gamma'), 'non-member does not');
  assert.equal((await call('PATCH', '/api/rules/bulk', { ids: [ids.gamma], scope: 'group', scope_id: 424242 })).status, 400);
});

test('a bulk scope change that would duplicate a rule fails as a whole', async () => {
  // a second 'beta' already lives in the group
  await call('POST', '/api/rules', { keyword: 'beta', action: 'warn', scope: 'group', scope_id: groupId });
  const res = await call('PATCH', '/api/rules/bulk', { ids: [ids.alpha, ids.beta], scope: 'group', scope_id: groupId });
  assert.equal(res.status, 409);
  assert.deepEqual((await res.json()).conflicts, ['beta']);
  const { rows } = await db.query(`SELECT keyword, scope FROM rules WHERE id = ANY($1::int[]) ORDER BY keyword`, [[ids.alpha, ids.beta]]);
  assert.deepEqual(rows.map((r) => r.scope), ['org', 'org'], 'nothing moved');
});

test('the overview counts only active rules', async () => {
  await call('PATCH', '/api/rules/bulk', { ids: [ids.alpha], enabled: false });
  const d = await (await call('GET', '/api/dashboard?tz=UTC')).json();
  const { rows: [{ n }] } = await db.query(`SELECT COUNT(*)::int AS n FROM rules WHERE org_id = $1 AND enabled`, [orgId]);
  assert.equal(d.active_rules, n);
});
