const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { db, resetDb, startApp } = require('./helpers');
const { signToken } = require('../src/services/tokens');

let api, tok, empTok, orgId;
const get = (q = '', t = tok) => fetch(`${api.baseUrl}/api/dashboard${q}`, { headers: { Authorization: `Bearer ${t}` } });

async function violation(org, { action = 'warn', keyword = 'hell', email = 'e@d.test', name = null, url = 'https://claude.ai/chat/1', at = 'NOW()' } = {}) {
  await db.query(
    `INSERT INTO violations (org_id, keyword, action, url, user_email, user_name, created_at) VALUES ($1,$2,$3,$4,$5,$6, ${at})`,
    [org, keyword, action, url, email, name]
  );
}

before(async () => {
  await resetDb();
  api = await startApp();
  await db.withTransaction(async (c) => {
    orgId = (await c.query(`INSERT INTO organisations (name) VALUES ('D') RETURNING id`)).rows[0].id;
    const other = (await c.query(`INSERT INTO organisations (name) VALUES ('Other') RETURNING id`)).rows[0].id;
    const adm = (await c.query(`INSERT INTO users (email, password, role, org_id, name) VALUES ('a@d.test','x','admin',$1,'Ada Admin') RETURNING id`, [orgId])).rows[0].id;
    const emp = (await c.query(`INSERT INTO users (email, password, role, org_id, name) VALUES ('e@d.test','x','employee',$1,'Eve Employee') RETURNING id`, [orgId])).rows[0].id;
    await c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1,$3,'owner'), ($2,$3,'employee')`, [adm, emp, orgId]);
    await c.query(`INSERT INTO rules (org_id, keyword, action, rule_type, label) VALUES ($1,'hell','warn','keyword',NULL)`, [orgId]);
    tok = signToken({ userId: adm, email: 'a@d.test', orgId, role: 'owner' });
    empTok = signToken({ userId: emp, email: 'e@d.test', orgId, role: 'employee' });
    // another tenant's data must never show up
    await c.query(`INSERT INTO violations (org_id, keyword, action, url) VALUES ($1,'secret','hard_block','https://claude.ai/x')`, [other]);
  });
  await violation(orgId, { action: 'warn' });
  await violation(orgId, { action: 'warn' });
  await violation(orgId, { action: 'redact', keyword: 'daljeet' });
  await violation(orgId, { action: 'hard_block', keyword: 'ssn', url: 'https://chatgpt.com/c/1' });
  await violation(orgId, { action: 'silent_log', keyword: 'password', email: 'a@d.test' });
  await violation(orgId, { action: 'warn', at: "NOW() - INTERVAL '3 days'" });
  await violation(orgId, { action: 'warn', at: "NOW() - INTERVAL '40 days'" });
});
after(async () => { await api.close(); await db.pool.end(); });

test('admin only, validated range and timezone', async () => {
  assert.equal((await get('', empTok)).status, 403);
  assert.equal((await get('?days=7')).status, 400);
  assert.equal((await get('?tz=Not/AZone')).status, 400);
  assert.equal((await get("?tz=UTC';DROP")).status, 400);
  assert.equal((await get('?days=90&tz=Asia/Kolkata')).status, 200);
  // Chrome in India sends the superseded name; it must still load (Postgres 18 drops it).
  const calcutta = await get('?tz=Asia/Calcutta');
  assert.equal(calcutta.status, 200);
  assert.equal((await calcutta.json()).timezone, 'Asia/Kolkata');
});

test('kpis count calendar periods and blocks, scoped to the org', async () => {
  const d = await (await get('?tz=UTC')).json();
  assert.equal(d.kpis.today, 5);
  assert.equal(d.kpis.blocks_today, 1);
  assert.ok(d.kpis.month >= 5);
  assert.equal(d.active_rules, 1);
  assert.equal(d.timezone, 'UTC');
});

test('series has one bucket per day, oldest first, split by action', async () => {
  for (const days of [14, 30, 90]) {
    const d = await (await get(`?days=${days}&tz=UTC`)).json();
    assert.equal(d.series.length, days);
    assert.ok(d.series[0].date < d.series.at(-1).date);
  }
  const d = await (await get('?days=14&tz=UTC')).json();
  const last = d.series.at(-1);
  assert.deepEqual({ warn: last.warn, redact: last.redact, block: last.block, log: last.log }, { warn: 2, redact: 1, block: 1, log: 1 });
  assert.equal(d.series.reduce((a, x) => a + x.warn, 0), 3, 'the 40-day-old warn is outside the range');
  assert.deepEqual(d.range_totals, { total: 6, hard_block: 1 });
});

test('recent rows carry the user name, rule type and LLM url; newest first', async () => {
  const d = await (await get('?tz=UTC')).json();
  assert.equal(d.recent.length, 6);
  assert.equal(d.recent[0].keyword, 'password', 'the last inserted row comes first');
  assert.equal(d.recent[0].user_name, 'Ada Admin', 'name from the users table');
  assert.equal(d.recent.find((r) => r.keyword === 'ssn').user_name, 'Eve Employee');
  assert.equal(d.recent.find((r) => r.keyword === 'hell').rule_type, 'keyword');
  assert.ok(!d.recent.some((r) => r.keyword === 'secret'), 'no cross-tenant rows');
});

test('breakdowns: by LLM this week, top terms and users in range', async () => {
  const d = await (await get('?tz=UTC')).json();
  const byName = Object.fromEntries(d.by_llm_week.map((x) => [x.llm, x.count]));
  assert.equal(byName.ChatGPT, 1);
  assert.ok(byName.Claude >= 4);
  assert.deepEqual(d.top_terms[0], { keyword: 'hell', count: 3 });
  assert.equal(d.top_users[0].email, 'e@d.test');
  assert.equal(d.top_users[0].name, 'Eve Employee');
  assert.equal(d.top_users[0].count, 5);
});

test('violations stats count today in the viewer timezone, matching the Overview', async () => {
  const stats = await (await fetch(`${api.baseUrl}/api/violations/stats?tz=UTC`, { headers: { Authorization: `Bearer ${tok}` } })).json();
  const d = await (await get('?tz=UTC')).json();
  assert.equal(stats.today, d.kpis.today);
  assert.equal((await fetch(`${api.baseUrl}/api/violations/stats?tz=bad zone`, { headers: { Authorization: `Bearer ${tok}` } })).status, 400);
});
