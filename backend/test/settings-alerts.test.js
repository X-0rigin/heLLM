// Settings page API, violation alerts, destructive actions with typed
// confirmation, and escaping in email templates.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { db, resetDb, startApp } = require('./helpers');
const { signToken } = require('../src/services/tokens');
const { alertViolation, settled } = require('../src/services/alerts');
const { esc } = require('../src/services/email');
const { DEFAULT_RULES } = require('../src/services/seedOrg');

let api, tok, empTok, orgId, other, ids = {};
const call = async (method, path, body, t = tok) => {
  const r = await fetch(api.baseUrl + path, {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
};
const alertsOff = () => ({ hard_block: { enabled: false, email: '' }, warn: { enabled: false, email: '' }, redact: { enabled: false, email: '' }, silent_log: { enabled: false, email: '' } });

before(async () => {
  await resetDb();
  api = await startApp();
  await db.withTransaction(async (c) => {
    orgId = (await c.query(`INSERT INTO organisations (name) VALUES ('Acme') RETURNING id`)).rows[0].id;
    other = (await c.query(`INSERT INTO organisations (name) VALUES ('Other') RETURNING id`)).rows[0].id;
    await c.query(`INSERT INTO settings (org_id) VALUES ($1), ($2)`, [orgId, other]);
    ids.admin = (await c.query(`INSERT INTO users (email, password, role, org_id, name) VALUES ('admin@acme.test','x','admin',$1,'Ada') RETURNING id`, [orgId])).rows[0].id;
    ids.emp = (await c.query(`INSERT INTO users (email, password, role, org_id) VALUES ('emp@acme.test','x','employee',$1) RETURNING id`, [orgId])).rows[0].id;
    ids.mgr = (await c.query(`INSERT INTO users (email, password, role, org_id) VALUES ('mgr@acme.test','x','manager',$1) RETURNING id`, [orgId])).rows[0].id;
    ids.otherMgr = (await c.query(`INSERT INTO users (email, password, role, org_id) VALUES ('mgr2@acme.test','x','manager',$1) RETURNING id`, [orgId])).rows[0].id;
    await c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1,$5,'owner'), ($2,$5,'employee'), ($3,$5,'manager'), ($4,$5,'manager')`, [ids.admin, ids.emp, ids.mgr, ids.otherMgr, orgId]);
    const g = (await c.query(`INSERT INTO groups (org_id, name) VALUES ($1,'Eng') RETURNING id`, [orgId])).rows[0].id;
    const g2 = (await c.query(`INSERT INTO groups (org_id, name) VALUES ($1,'Sales') RETURNING id`, [orgId])).rows[0].id;
    await c.query(`INSERT INTO user_groups (user_id, group_id) VALUES ($1,$3), ($2,$3), ($4,$5)`, [ids.emp, ids.mgr, g, ids.otherMgr, g2]);
    ids.ruleNone = (await c.query(`INSERT INTO rules (org_id, keyword, action, rule_type, notify) VALUES ($1,'secret','hard_block','keyword','none') RETURNING id`, [orgId])).rows[0].id;
    ids.ruleMgr = (await c.query(`INSERT INTO rules (org_id, keyword, action, rule_type, notify) VALUES ($1,'roadmap','warn','keyword','admin_manager') RETURNING id`, [orgId])).rows[0].id;
    tok = signToken({ userId: ids.admin, email: 'admin@acme.test', orgId, role: 'owner' });
    empTok = signToken({ userId: ids.emp, email: 'emp@acme.test', orgId, role: 'employee' });
  });
});
after(async () => { await api.close(); await db.pool.end(); });

const violation = async (ruleId, action, keyword = 'secret') => (await db.query(
  `INSERT INTO violations (org_id, rule_id, keyword, action, url, user_email, snippet) VALUES ($1,$2,$3,$4,'https://claude.ai/chat/1','emp@acme.test','my secret is hunter2') RETURNING id`,
  [orgId, ruleId, keyword, action])).rows[0].id;

test('settings read the real organisation name and save the whole form with who saved it', async () => {
  let r = await call('GET', '/api/settings');
  assert.equal(r.status, 200);
  assert.equal(r.body.settings.org_name, 'Acme');
  assert.deepEqual(Object.keys(r.body.settings.alerts), ['hard_block', 'warn', 'redact', 'silent_log']);
  assert.equal(r.body.settings.api_key, undefined, 'the unused API key is gone');

  r = await call('PUT', '/api/settings', { org_name: ' Acme Ltd ', notification_email: 'Sec@Acme.test', alerts: { ...alertsOff(), hard_block: { enabled: true, email: '' } } });
  assert.equal(r.status, 200);
  assert.equal(r.body.settings.org_name, 'Acme Ltd');
  assert.equal(r.body.settings.notification_email, 'sec@acme.test');
  assert.equal(r.body.settings.updated_by.email, 'admin@acme.test');
  assert.equal((await db.query('SELECT name FROM organisations WHERE id = $1', [orgId])).rows[0].name, 'Acme Ltd');
  const me = await call('GET', '/api/auth/me');
  assert.equal((me.body.user ?? me.body).org_name, 'Acme Ltd', 'the sidebar name follows');
});

test('settings validation: an enabled alert needs an address; bad addresses and names are refused', async () => {
  const base = { org_name: 'Acme Ltd', notification_email: '', alerts: alertsOff() };
  let r = await call('PUT', '/api/settings', { ...base, alerts: { ...alertsOff(), warn: { enabled: true, email: '' } } });
  assert.equal(r.status, 400);
  assert.equal(r.body.field, 'notification_email');
  r = await call('PUT', '/api/settings', { ...base, alerts: { ...alertsOff(), warn: { enabled: true, email: 'warn@acme.test' } } });
  assert.equal(r.status, 200, 'its own recipient is enough');
  assert.equal((await call('PUT', '/api/settings', { ...base, notification_email: 'nope' })).status, 400);
  assert.equal((await call('PUT', '/api/settings', { ...base, org_name: '  ' })).status, 400);
  assert.equal((await call('PUT', '/api/settings', { ...base, alerts: { warn: { enabled: true, email: '' } } })).status, 400);
  assert.equal((await call('PUT', '/api/settings', base, empTok)).status, 403);
  await call('PUT', '/api/settings', { ...base, notification_email: 'sec@acme.test', alerts: { ...alertsOff(), hard_block: { enabled: true, email: '' } } });
});

test('alerts: org switch, rule override with managers, no captured text, throttling, and outcomes', async () => {
  const sent = [];
  const send = async (m) => { sent.push(m); };

  // Block is on with the default address.
  const v1 = await violation(ids.ruleNone, 'hard_block');
  let out = await alertViolation(v1, { send });
  assert.deepEqual(out, { outcome: 'sent', sentTo: ['sec@acme.test'] });
  assert.equal(sent[0].ruleLabel, 'secret');
  assert.equal(sent[0].llm, 'Claude');
  assert.ok(!JSON.stringify(sent[0]).includes('hunter2'), 'the snippet never reaches the email');
  let { rows: [row] } = await db.query('SELECT notify_outcome, notified_to, notified_at FROM violations WHERE id = $1', [v1]);
  assert.deepEqual([row.notify_outcome, row.notified_to], ['sent', ['sec@acme.test']]);
  assert.ok(row.notified_at);

  // Same recipient and action within 10 minutes: held back, then reported.
  const v2 = await violation(ids.ruleNone, 'hard_block');
  out = await alertViolation(v2, { send });
  assert.equal(out.outcome, 'throttled');
  await db.query(`UPDATE alert_throttle SET last_sent_at = NOW() - INTERVAL '11 minutes' WHERE org_id = $1`, [orgId]);
  const v3 = await violation(ids.ruleNone, 'hard_block');
  out = await alertViolation(v3, { send });
  assert.equal(out.outcome, 'sent');
  assert.equal(sent.at(-1).heldBack, 1);

  // Warn is off for the org, but the rule asks for admin + manager.
  const v4 = await violation(ids.ruleMgr, 'warn', 'roadmap');
  out = await alertViolation(v4, { send });
  assert.deepEqual(out.sentTo.sort(), ['mgr@acme.test', 'sec@acme.test'], 'only managers sharing a group with the user');

  // Redact is off and the rule does not ask: nothing sent.
  const v5 = await violation(null, 'redact', 'x');
  assert.deepEqual(await alertViolation(v5, { send }), { outcome: 'off', sentTo: [] });

  // A provider failure is recorded, not thrown.
  await db.query(`DELETE FROM alert_throttle WHERE org_id = $1`, [orgId]);
  const v6 = await violation(ids.ruleNone, 'hard_block');
  out = await alertViolation(v6, { send: async () => { throw new Error('provider down'); } });
  assert.equal(out.outcome, 'failed');
});

test('a reported violation is alerted in the background and the outcome is readable', async () => {
  await db.query(`DELETE FROM alert_throttle WHERE org_id = $1`, [orgId]);
  const r = await call('POST', '/api/violations', { rule_id: ids.ruleNone, keyword: 'secret', action: 'hard_block', url: 'https://claude.ai/x', snippet: 's' }, empTok);
  assert.equal(r.status, 201);
  await settled();
  const one = await call('GET', `/api/violations/${r.body.id}`);
  assert.equal(one.body.notify_outcome, 'failed', 'no email provider in tests');
});

test('clearing violations and resetting rules require the organisation name', async () => {
  assert.equal((await call('DELETE', '/api/violations/bulk', { confirm: 'acme' })).status, 400);
  assert.equal((await call('POST', '/api/rules/reset', {})).status, 400);
  assert.ok((await db.query('SELECT COUNT(*)::int AS n FROM violations WHERE org_id = $1', [orgId])).rows[0].n > 0);

  let r = await call('POST', '/api/rules/reset', { confirm: 'Acme Ltd' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { removed: 2, restored: DEFAULT_RULES.length });
  const { rows } = await db.query('SELECT keyword FROM rules WHERE org_id = $1', [orgId]);
  assert.equal(rows.length, DEFAULT_RULES.length);

  r = await call('DELETE', '/api/violations/bulk', { confirm: 'Acme Ltd' });
  assert.equal(r.status, 200);
  assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM violations WHERE org_id = $1', [orgId])).rows[0].n, 0);
  const audit = await db.query(`SELECT event_type FROM audit_logs WHERE org_id = $1 AND event_type IN ('rules.reset','violations.cleared') ORDER BY id`, [orgId]);
  assert.deepEqual(audit.rows.map(a => a.event_type), ['rules.reset', 'violations.cleared']);
  assert.equal((await call('POST', '/api/rules/reset', { confirm: 'Acme Ltd' }, empTok)).status, 403);
});

test('the shared email escaper neutralises markup', () => {
  assert.equal(esc(`<a href="x">Tom & 'Jerry'</a>`), '&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;');
  assert.equal(esc(null), '');
});
