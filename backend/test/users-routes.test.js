// Invite and role edits keep memberships (source of truth) and users.role (mirror)
// in step; listings show the membership role.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { db, resetDb, startApp } = require('./helpers');
const { signToken } = require('../src/services/tokens');

let api, orgId, adminToken;

const call = (method, path, body) =>
  fetch(api.baseUrl + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: body ? JSON.stringify(body) : undefined,
  });

before(async () => {
  await resetDb();
  api = await startApp();
  await db.withTransaction(async (c) => {
    orgId = (await c.query(`INSERT INTO organisations (name, admin_email) VALUES ('Org', 'own@o.test') RETURNING id`)).rows[0].id;
    const adminId = (await c.query(
      `INSERT INTO users (email, password, role, org_id, can_access_console) VALUES ('own@o.test', 'x', 'admin', $1, true) RETURNING id`, [orgId]
    )).rows[0].id;
    await c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, 'owner')`, [adminId, orgId]);
    adminToken = signToken({ userId: adminId, email: 'own@o.test', orgId, role: 'owner', canAccessConsole: true });
  });
});
after(async () => {
  await api.close();
  await db.pool.end();
});

let invitedId;

test('POST /api/users creates the user and a membership with the same role', async () => {
  const res = await call('POST', '/api/users', { email: 'New@o.test', name: 'New Person', role: 'manager' });
  const body = await res.json();
  assert.equal(res.status, 201, JSON.stringify(body));
  invitedId = body.user.id;
  const { rows } = await db.query(`SELECT role FROM memberships WHERE user_id = $1 AND org_id = $2`, [invitedId, orgId]);
  assert.equal(rows[0].role, 'manager');
  assert.equal((await db.query(`SELECT role FROM users WHERE id = $1`, [invitedId])).rows[0].role, 'manager');
});

test('POST /api/users refuses the reserved anonymous device domain', async () => {
  const res = await call('POST', '/api/users', { email: 'device-1@anonymous.hellm.invalid', role: 'employee' });
  assert.equal(res.status, 400);
});

test('PATCH /api/users/:id role updates the membership and the mirror', async () => {
  const res = await call('PATCH', `/api/users/${invitedId}`, { role: 'admin' });
  const patched = await res.json();
  assert.equal(res.status, 200, JSON.stringify(patched));
  const m = (await db.query(`SELECT role FROM memberships WHERE user_id = $1`, [invitedId])).rows[0];
  const u = (await db.query(`SELECT role FROM users WHERE id = $1`, [invitedId])).rows[0];
  assert.equal(m.role, 'admin');
  assert.equal(u.role, 'admin');
});

test('PATCH /api/users/:id cannot assign owner', async () => {
  const res = await call('PATCH', `/api/users/${invitedId}`, { role: 'owner' });
  assert.equal(res.status, 400);
});

test('the owner cannot be demoted or deactivated through the users routes', async () => {
  const { rows: [owner] } = await db.query(`SELECT id FROM users WHERE email = 'own@o.test'`);
  let res = await call('PATCH', `/api/users/${owner.id}`, { role: 'employee' });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).code, 'owner_protected');
  res = await call('PATCH', `/api/users/${owner.id}`, { status: 'inactive' });
  assert.equal(res.status, 409);
  res = await call('DELETE', `/api/users/${owner.id}`);
  assert.equal(res.status, 409);
  const { rows: [m] } = await db.query(`SELECT role FROM memberships WHERE user_id = $1`, [owner.id]);
  assert.equal(m.role, 'owner');
  // a name change is still fine
  res = await call('PATCH', `/api/users/${owner.id}`, { name: 'The Owner' });
  assert.equal(res.status, 200);
});

test('GET /api/groups/:id and GET /api/search report the membership role', async () => {
  const { rows: [g] } = await db.query(`INSERT INTO groups (name, org_id) VALUES ('G', $1) RETURNING id`, [orgId]);
  await db.query(`INSERT INTO user_groups (user_id, group_id) VALUES ($1, $2)`, [invitedId, g.id]);
  const grp = await (await call('GET', `/api/groups/${g.id}`)).json();
  const member = grp.group.members.find((u) => u.id === invitedId);
  assert.ok(member, JSON.stringify(grp).slice(0, 200));
  assert.equal(member.role, 'admin');
  const search = await (await call('GET', '/api/search?q=New')).json();
  assert.equal(search.users.find((u) => u.id === invitedId).role, 'admin');
});

test('GET /api/users shows the membership role and filters by it', async () => {
  const all = await (await call('GET', '/api/users')).json();
  const byEmail = Object.fromEntries(all.users.map((u) => [u.email, u.role]));
  assert.equal(byEmail['own@o.test'], 'owner');
  assert.equal(byEmail['new@o.test'], 'admin');

  const owners = await (await call('GET', '/api/users?role=owner')).json();
  assert.deepEqual(owners.users.map((u) => u.email), ['own@o.test']);
  assert.equal(owners.total, 1);
});

test('GET /api/users/:id shows the membership role', async () => {
  const { user } = await (await call('GET', `/api/users/${invitedId}`)).json();
  assert.equal(user.role, 'admin');
});
