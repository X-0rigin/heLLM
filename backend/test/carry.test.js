const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db, resetDb, startApp, count } = require('./helpers');
const { signToken } = require('../src/services/tokens');
const { canCarry } = require('../src/services/carry');

const SQL_029 = fs.readFileSync(path.join(__dirname, '..', 'src', 'migrations', '029_carry_access.sql'), 'utf8');

let api;
const ids = {};
const tok = {};

const req = (method, path, body, token) =>
  fetch(api.baseUrl + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Forwarded-For': '10.6.0.1' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const envelope = {
  source_platform: 'claude',
  raw_content: { version: '1.0', source_platform: 'claude', captured_at: '2026-10-25T00:00:00Z', conversation: [{ role: 'user', content: 'hi' }], metadata: {} },
};

const userView = (id, orgId, orgKind = 'team', authKind = 'password') => ({ id, org_id: orgId, org_kind: orgKind, auth_kind: authKind });

before(async () => {
  await resetDb();
  api = await startApp();
  await db.withTransaction(async (c) => {
    ids.team = (await c.query(`INSERT INTO organisations (name) VALUES ('Team') RETURNING id`)).rows[0].id;
    ids.other = (await c.query(`INSERT INTO organisations (name) VALUES ('Other') RETURNING id`)).rows[0].id;
    ids.personal = (await c.query(`INSERT INTO organisations (name, kind, plan) VALUES ('Personal', 'personal', 'free') RETURNING id`)).rows[0].id;
    const user = async (email, role, orgId, authKind = 'password') =>
      (await c.query(`INSERT INTO users (email, password, role, org_id, auth_kind) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [email, authKind === 'device' ? null : 'x', role, orgId, authKind])).rows[0].id;
    const member = (u, o, r) => c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, $3)`, [u, o, r]);
    ids.admin = await user('admin@t.test', 'admin', ids.team); await member(ids.admin, ids.team, 'owner');
    ids.alice = await user('alice@t.test', 'employee', ids.team); await member(ids.alice, ids.team, 'employee');
    ids.bob   = await user('bob@t.test', 'employee', ids.team);   await member(ids.bob, ids.team, 'employee');
    ids.otherUser = await user('o@other.test', 'employee', ids.other); await member(ids.otherUser, ids.other, 'employee');
    ids.device = await user('device-x@anonymous.hellm.invalid', 'employee', ids.personal, 'device'); await member(ids.device, ids.personal, 'owner');
    ids.g1 = (await c.query(`INSERT INTO groups (name, org_id) VALUES ('Eng', $1) RETURNING id`, [ids.team])).rows[0].id;
    ids.gOther = (await c.query(`INSERT INTO groups (name, org_id) VALUES ('Foreign', $1) RETURNING id`, [ids.other])).rows[0].id;
    await c.query(`INSERT INTO user_groups (user_id, group_id) VALUES ($1, $2)`, [ids.alice, ids.g1]);
  });
  tok.admin  = signToken({ userId: ids.admin, email: 'admin@t.test', orgId: ids.team, role: 'owner' });
  tok.alice  = signToken({ userId: ids.alice, email: 'alice@t.test', orgId: ids.team, role: 'employee' });
  tok.bob    = signToken({ userId: ids.bob, email: 'bob@t.test', orgId: ids.team, role: 'employee' });
  tok.device = signToken({ userId: ids.device, email: 'device-x@anonymous.hellm.invalid', orgId: ids.personal, role: 'owner', authKind: 'device' });
});
after(async () => {
  await api.close();
  await db.pool.end();
});

test('migration 029 seeds personal orgs enabled and team orgs disabled, idempotently', async () => {
  await db.query(SQL_029);
  const { rows } = await db.query(`SELECT org_id, enabled, scope FROM carry_access ORDER BY org_id`);
  const byOrg = Object.fromEntries(rows.map((r) => [r.org_id, r]));
  assert.equal(byOrg[ids.team].enabled, false);
  assert.equal(byOrg[ids.other].enabled, false);
  assert.equal(byOrg[ids.personal].enabled, true);
  assert.equal(byOrg[ids.personal].scope, 'all');
  await db.query(SQL_029);
  assert.equal(await count('carry_access'), 3);
  await assert.rejects(db.query(`UPDATE carry_access SET scope = 'everyone' WHERE org_id = $1`, [ids.team]), (e) => e.code === '23514');
});

test('canCarry: device identity on a personal org always passes; team org row disabled → disabled', async () => {
  assert.deepEqual(await canCarry(userView(ids.device, ids.personal, 'personal', 'device')), { enabled: true, source: 'personal' });
  assert.deepEqual(await canCarry(userView(ids.bob, ids.team)), { enabled: false, source: 'disabled' });
});

test('canCarry: missing row defaults by org kind', async () => {
  await db.query(`DELETE FROM carry_access WHERE org_id IN ($1, $2)`, [ids.team, ids.personal]);
  assert.deepEqual(await canCarry(userView(ids.bob, ids.team)), { enabled: false, source: 'disabled' });
  assert.deepEqual(await canCarry(userView(99999, ids.personal, 'personal')), { enabled: true, source: 'default' });
  await db.query(SQL_029); // restore rows
});

test('canCarry: scope all → org; scope groups → group membership; scope users → direct listing', async () => {
  await db.query(`UPDATE carry_access SET enabled = true, scope = 'all' WHERE org_id = $1`, [ids.team]);
  assert.deepEqual(await canCarry(userView(ids.bob, ids.team)), { enabled: true, source: 'org' });

  await db.query(`UPDATE carry_access SET scope = 'groups' WHERE org_id = $1`, [ids.team]);
  await db.query(`INSERT INTO carry_access_targets (org_id, target_type, target_id) VALUES ($1, 'group', $2)`, [ids.team, ids.g1]);
  assert.deepEqual(await canCarry(userView(ids.alice, ids.team)), { enabled: true, source: 'group' });
  assert.deepEqual(await canCarry(userView(ids.bob, ids.team)), { enabled: false, source: 'not_targeted' });

  await db.query(`UPDATE carry_access SET scope = 'users' WHERE org_id = $1`, [ids.team]);
  await db.query(`INSERT INTO carry_access_targets (org_id, target_type, target_id) VALUES ($1, 'user', $2)`, [ids.team, ids.bob]);
  assert.deepEqual(await canCarry(userView(ids.bob, ids.team)), { enabled: true, source: 'user' });
  assert.deepEqual(await canCarry(userView(ids.alice, ids.team)), { enabled: false, source: 'not_targeted' }, 'group listing does not count under scope users');

  await db.query(`DELETE FROM carry_access_targets WHERE org_id = $1`, [ids.team]);
  await db.query(`UPDATE carry_access SET enabled = false, scope = 'all' WHERE org_id = $1`, [ids.team]);
});

test('GET /api/carry-access is admin-only and returns config, targets and the resolved table', async () => {
  assert.equal((await req('GET', '/api/carry-access', undefined, tok.bob)).status, 403);
  const res = await req('GET', '/api/carry-access', undefined, tok.admin);
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.enabled, false);
  assert.equal(body.scope, 'all');
  assert.deepEqual(body.targets, { groups: [], users: [] });
  assert.deepEqual(body.resolved.map((r) => [r.email, r.enabled, r.source]), [
    ['admin@t.test', false, 'disabled'], ['alice@t.test', false, 'disabled'], ['bob@t.test', false, 'disabled'],
  ]);
});

test('PUT /api/carry-access replaces the configuration and targets, audits, and resolves', async () => {
  const res = await req('PUT', '/api/carry-access', { enabled: true, scope: 'groups', group_ids: [ids.g1, ids.g1] }, tok.admin);
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.enabled, true);
  assert.equal(body.scope, 'groups');
  assert.deepEqual(body.targets.groups.map((g) => g.id), [ids.g1]);
  assert.equal(body.updated_by.email, 'admin@t.test');
  const alice = body.resolved.find((r) => r.email === 'alice@t.test');
  assert.deepEqual([alice.enabled, alice.source, alice.via_groups], [true, 'group', ['Eng']]);
  assert.equal(body.resolved.find((r) => r.email === 'bob@t.test').source, 'not_targeted');
  assert.deepEqual(alice.group_ids, [ids.g1], 'every group the member is in, for the unsaved preview');
  assert.deepEqual(body.resolved.find((r) => r.email === 'bob@t.test').group_ids, []);
  assert.equal(await count('carry_access_targets', 'WHERE org_id = $1', [ids.team]), 1);
  assert.equal(await count('audit_logs', `WHERE event_type = 'carry_access.updated' AND org_id = $1`, [ids.team]), 1);

  // switching to users replaces the group targets wholesale
  const res2 = await req('PUT', '/api/carry-access', { enabled: true, scope: 'users', user_ids: [ids.bob] }, tok.admin);
  const body2 = await res2.json();
  assert.equal(res2.status, 200);
  assert.deepEqual(body2.targets.groups, []);
  assert.deepEqual(body2.targets.users.map((u) => u.id), [ids.bob]);
  assert.equal(body2.resolved.find((r) => r.email === 'bob@t.test').source, 'user');
});

test('PUT is atomic: a foreign target is rejected and nothing changes', async () => {
  const before = await (await req('GET', '/api/carry-access', undefined, tok.admin)).json();
  const audits = await count('audit_logs', `WHERE event_type = 'carry_access.updated'`);

  let res = await req('PUT', '/api/carry-access', { enabled: false, scope: 'groups', group_ids: [ids.g1, ids.gOther] }, tok.admin);
  assert.equal(res.status, 400);
  res = await req('PUT', '/api/carry-access', { enabled: false, scope: 'users', user_ids: [ids.bob, ids.otherUser] }, tok.admin);
  assert.equal(res.status, 400);
  res = await req('PUT', '/api/carry-access', { enabled: false, scope: 'users', user_ids: [ids.device] }, tok.admin);
  assert.equal(res.status, 400, 'device identities cannot be targets');
  res = await req('PUT', '/api/carry-access', { enabled: 'yes', scope: 'all' }, tok.admin);
  assert.equal(res.status, 400);
  res = await req('PUT', '/api/carry-access', { enabled: true, scope: 'everyone' }, tok.admin);
  assert.equal(res.status, 400);

  const after = await (await req('GET', '/api/carry-access', undefined, tok.admin)).json();
  assert.deepEqual({ enabled: after.enabled, scope: after.scope, targets: after.targets }, { enabled: before.enabled, scope: before.scope, targets: before.targets });
  assert.equal(await count('audit_logs', `WHERE event_type = 'carry_access.updated'`), audits);
  assert.equal((await req('PUT', '/api/carry-access', { enabled: true, scope: 'all' }, tok.bob)).status, 403);
});

test('contexts and transfers return 403 carry_disabled for users without access; device identities pass', async () => {
  // state from the previous test: enabled, scope users, bob listed
  let res = await req('POST', '/api/contexts', envelope, tok.alice);
  assert.equal(res.status, 403);
  assert.equal((await res.json()).code, 'carry_disabled');
  assert.equal(await count('contexts'), 0);

  res = await req('POST', '/api/contexts', envelope, tok.bob);
  const ctx = await res.json();
  assert.equal(res.status, 201, JSON.stringify(ctx));

  res = await req('POST', '/api/transfers', { context_id: ctx.id, source_platform: 'claude', target_platform: 'gemini' }, tok.bob);
  assert.equal(res.status, 201);

  await db.query(`UPDATE carry_access SET enabled = false WHERE org_id = $1`, [ids.team]);
  res = await req('POST', '/api/transfers', { context_id: ctx.id, source_platform: 'claude', target_platform: 'gemini' }, tok.bob);
  assert.equal(res.status, 403);
  assert.equal((await res.json()).code, 'carry_disabled');
  assert.equal(await count('transfers'), 1);

  res = await req('POST', '/api/contexts', envelope, tok.device);
  assert.equal(res.status, 201, 'device identity on a personal org always passes');
});

test('GET /api/policy carries the resolved carry flag', async () => {
  let body = await (await req('GET', '/api/policy', undefined, tok.bob)).json();
  assert.deepEqual(body.carry, { enabled: false, source: 'disabled' });
  await db.query(`UPDATE carry_access SET enabled = true, scope = 'all' WHERE org_id = $1`, [ids.team]);
  body = await (await req('GET', '/api/policy', undefined, tok.bob)).json();
  assert.deepEqual(body.carry, { enabled: true, source: 'org' });
  body = await (await req('GET', '/api/policy', undefined, tok.device)).json();
  assert.deepEqual(body.carry, { enabled: true, source: 'personal' });
});

test('new organisations get a carry_access row from seedOrg: team disabled, personal (device register) enabled', async () => {
  const reg = await fetch(api.baseUrl + '/api/devices/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.6.0.9' },
    body: JSON.stringify({ device_id: crypto.randomUUID() }),
  });
  const regBody = await reg.json();
  assert.equal(reg.status, 200, JSON.stringify(regBody));
  const { rows: [p] } = await db.query(`SELECT enabled, scope FROM carry_access WHERE org_id = $1`, [regBody.org.id]);
  assert.deepEqual(p, { enabled: true, scope: 'all' });

  const signup = await fetch(api.baseUrl + '/api/auth/signup', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.6.0.10' },
    body: JSON.stringify({ name: 'N', email: 'n@new.test', company: 'New Co', password: 'password123' }),
  });
  assert.equal(signup.status, 201, await signup.text());
  const { rows: [orgRow] } = await db.query(`SELECT org_id FROM users WHERE email = 'n@new.test'`);
  const { rows: [t] } = await db.query(`SELECT enabled FROM carry_access WHERE org_id = $1`, [orgRow.org_id]);
  assert.equal(t.enabled, false);
});
