// Users page API: the directory list, create with groups and invitations,
// CSV import, bulk role/status, group membership in bulk, resend safety,
// presence from policy fetches, and CSPRNG temporary passwords.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { db, resetDb, startApp } = require('./helpers');
const { signToken } = require('../src/services/tokens');
const { tempPassword, BCRYPT_COST } = require('../src/services/password');

let api, tok, empTok, otherTok, orgId, ids = {};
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
    orgId = (await c.query(`INSERT INTO organisations (name) VALUES ('U') RETURNING id`)).rows[0].id;
    const other = (await c.query(`INSERT INTO organisations (name) VALUES ('Other') RETURNING id`)).rows[0].id;
    ids.owner = (await c.query(`INSERT INTO users (email, password, role, org_id, name) VALUES ('owner@u.test','x','admin',$1,'Olive Owner') RETURNING id`, [orgId])).rows[0].id;
    ids.emp = (await c.query(`INSERT INTO users (email, password, role, org_id, name, last_login_at) VALUES ('emp@u.test','x','employee',$1,'Eve Emp', NOW()) RETURNING id`, [orgId])).rows[0].id;
    ids.otherAdmin = (await c.query(`INSERT INTO users (email, password, role, org_id) VALUES ('a@other.test','x','admin',$1) RETURNING id`, [other])).rows[0].id;
    await c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1,$3,'owner'), ($2,$3,'employee'), ($4,$5,'owner')`, [ids.owner, ids.emp, orgId, ids.otherAdmin, other]);
    ids.g1 = (await c.query(`INSERT INTO groups (org_id, name) VALUES ($1,'Eng') RETURNING id`, [orgId])).rows[0].id;
    ids.g2 = (await c.query(`INSERT INTO groups (org_id, name) VALUES ($1,'Sales') RETURNING id`, [orgId])).rows[0].id;
    ids.foreignGroup = (await c.query(`INSERT INTO groups (org_id, name) VALUES ($1,'Theirs') RETURNING id`, [other])).rows[0].id;
    await c.query(`INSERT INTO user_groups (user_id, group_id) VALUES ($1,$2), ($1,$3)`, [ids.emp, ids.g1, ids.g2]);
    for (let n = 0; n < 3; n++) {
      await c.query(`INSERT INTO violations (org_id, keyword, action, user_email) VALUES ($1,'k','warn','emp@u.test')`, [orgId]);
    }
    await c.query(`INSERT INTO violations (org_id, keyword, action, user_email, created_at) VALUES ($1,'k','warn','emp@u.test', NOW() - INTERVAL '20 days')`, [orgId]);
    tok = signToken({ userId: ids.owner, email: 'owner@u.test', orgId, role: 'owner' });
    empTok = signToken({ userId: ids.emp, email: 'emp@u.test', orgId, role: 'employee' });
    otherTok = signToken({ userId: ids.otherAdmin, email: 'a@other.test', orgId: other, role: 'owner' });
  });
});
after(async () => { await api.close(); await db.pool.end(); });

test('temporary passwords come from the CSPRNG alphabet and hashes use the shared cost', async () => {
  const a = tempPassword();
  assert.match(a, /^[A-HJ-NP-Za-km-np-z2-9]{14}$/);
  assert.notEqual(a, tempPassword());
  assert.equal(BCRYPT_COST, 12);
});

test('the list counts 14-day violations once per user, whatever their group count', async () => {
  const r = await call('GET', '/api/users');
  assert.equal(r.status, 200);
  const emp = r.body.users.find(u => u.id === ids.emp);
  assert.equal(emp.violations_14d, 3, 'not multiplied by the 2 groups; 20 days ago excluded');
  assert.deepEqual(emp.groups.map(g => g.name), ['Eng', 'Sales']);
  assert.equal(r.body.users.find(u => u.id === ids.owner).role, 'owner');
  assert.ok(!r.body.users.some(u => u.id === ids.otherAdmin));
  assert.equal((await call('GET', '/api/users', undefined, empTok)).status, 403);
});

test('create assigns groups, and returns the temporary password only when no email went out', async () => {
  const r = await call('POST', '/api/users', { email: ' New@U.test ', name: 'Nia New', role: 'manager', group_ids: [ids.g1], send_invite: false });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.email, 'new@u.test');
  assert.equal(r.body.emailSent, false);
  assert.match(r.body.tempPassword, /^.{14}$/);
  ids.newUser = r.body.user.id;
  const { rows: [u] } = await db.query('SELECT password, invited_at, can_access_console FROM users WHERE id = $1', [ids.newUser]);
  assert.ok(await bcrypt.compare(r.body.tempPassword, u.password));
  assert.equal(u.invited_at, null);
  assert.equal(u.can_access_console, false);
  assert.equal((await db.query('SELECT 1 FROM user_groups WHERE user_id = $1 AND group_id = $2', [ids.newUser, ids.g1])).rowCount, 1);

  assert.equal((await call('POST', '/api/users', { email: 'x@u.test', group_ids: [ids.foreignGroup] })).status, 400, 'another org\'s group');
  assert.equal((await db.query(`SELECT 1 FROM users WHERE email = 'x@u.test'`)).rowCount, 0, 'nothing half-created');
  assert.equal((await call('POST', '/api/users', { email: 'y@u.test', role: 'owner' })).status, 400);
  assert.equal((await call('POST', '/api/users', { email: 'new@u.test' })).status, 409);
});

test('import creates valid rows in one go, skips existing emails, and rejects bad files whole', async () => {
  const bad = await call('POST', '/api/users/import', { users: [{ email: 'ok1@u.test' }, { email: 'not-an-email' }, { email: 'ok1@u.test' }] });
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.body.problems.map(p => p.row), [2, 3]);
  assert.equal((await db.query(`SELECT 1 FROM users WHERE email = 'ok1@u.test'`)).rowCount, 0);

  const r = await call('POST', '/api/users/import', { users: [
    { email: 'ok1@u.test', name: 'One' }, { email: 'ok2@u.test', role: 'admin' }, { email: 'emp@u.test' },
  ], send_invite: true });
  assert.equal(r.status, 201);
  assert.deepEqual(r.body.created.map(u => u.email).sort(), ['ok1@u.test', 'ok2@u.test']);
  assert.deepEqual(r.body.skipped, ['emp@u.test']);
  assert.equal(r.body.invited, 0, 'no email service in tests');
  assert.equal(r.body.credentials.length, 2, 'so the admin gets the credentials instead');
  const { rows: [m] } = await db.query(`SELECT m.role, u.can_access_console FROM users u JOIN memberships m ON m.user_id = u.id WHERE u.email = 'ok2@u.test'`);
  assert.deepEqual([m.role, m.can_access_console], ['admin', true]);
  assert.equal((await call('POST', '/api/users/import', { users: [] })).status, 400);
});

test('bulk role and status run together, keep console access in step, and protect the owner', async () => {
  let r = await call('PATCH', '/api/users/bulk', { ids: [ids.emp, ids.newUser], role: 'admin' });
  assert.deepEqual(r.body, { updated: 2 });
  const { rows } = await db.query(`SELECT u.can_access_console, m.role FROM users u JOIN memberships m ON m.user_id = u.id AND m.org_id = u.org_id WHERE u.id = ANY($1) ORDER BY u.id`, [[ids.emp, ids.newUser]]);
  assert.deepEqual(rows.map(x => [x.role, x.can_access_console]), [['admin', true], ['admin', true]]);

  r = await call('PATCH', '/api/users/bulk', { ids: [ids.emp, ids.owner], status: 'inactive' });
  assert.equal(r.status, 409);
  assert.deepEqual(r.body.owners, ['owner@u.test']);
  assert.equal((await db.query(`SELECT status FROM users WHERE id = $1`, [ids.emp])).rows[0].status, 'active', 'nothing changed');

  r = await call('PATCH', '/api/users/bulk', { ids: [ids.emp, ids.otherAdmin], status: 'inactive' });
  assert.deepEqual(r.body, { updated: 1 }, 'another org\'s user is ignored');
  assert.equal((await db.query(`SELECT status FROM users WHERE id = $1`, [ids.otherAdmin])).rows[0].status, 'active');
  await call('PATCH', '/api/users/bulk', { ids: [ids.emp], status: 'active' });

  assert.equal((await call('PATCH', '/api/users/bulk', { ids: [ids.emp], role: 'owner' })).status, 400);
  assert.equal((await call('PATCH', '/api/users/bulk', { ids: [ids.emp], role: 'employee', status: 'active' })).status, 400);

  r = await call('PATCH', `/api/users/${ids.emp}`, { role: 'employee' });
  assert.equal(r.status, 200);
  assert.equal((await db.query('SELECT can_access_console FROM users WHERE id = $1', [ids.emp])).rows[0].can_access_console, false, 'demotion removes console access');
  assert.equal((await call('PATCH', '/api/users/bulk', { ids: [ids.newUser], role: 'employee' }, empTok)).status, 403, 'roles are read live: an employee again cannot');
});

test('groups take many members at once, all from the org', async () => {
  let r = await call('POST', `/api/groups/${ids.g2}/members`, { user_ids: [ids.newUser, ids.emp] });
  assert.equal(r.status, 201);
  assert.equal(r.body.added, 1, 'emp was already in Sales');
  r = await call('POST', `/api/groups/${ids.g2}/members`, { user_ids: [ids.otherAdmin] });
  assert.equal(r.status, 404);
  r = await call('POST', `/api/groups/${ids.g1}/members`, { user_id: ids.newUser });
  assert.equal(r.status, 201, 'the single-user form still works');
});

test('resend refuses members who have signed in, and presence comes from policy fetches', async () => {
  let r = await call('POST', `/api/users/${ids.emp}/resend-invite`);
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'already_signed_in');
  r = await call('POST', `/api/users/${ids.newUser}/resend-invite`);
  assert.equal(r.status, 200, 'never signed in, so it re-invites');
  assert.equal(r.body.emailSent, false, 'no email service in tests');
  const { rows: [pw] } = await db.query('SELECT password FROM users WHERE id = $1', [ids.newUser]);
  assert.ok(await bcrypt.compare(r.body.tempPassword, pw.password), 'the new password is handed to the admin, not lost');

  const newTok = signToken({ userId: ids.newUser, email: 'new@u.test', orgId, role: 'admin' });
  assert.equal((await call('GET', '/api/policy', undefined, newTok)).status, 200);
  await new Promise(res => setTimeout(res, 50));
  const first = (await db.query('SELECT extension_seen_at FROM users WHERE id = $1', [ids.newUser])).rows[0].extension_seen_at;
  assert.ok(first);
  await call('GET', '/api/policy', undefined, newTok);
  await new Promise(res => setTimeout(res, 50));
  const second = (await db.query('SELECT extension_seen_at FROM users WHERE id = $1', [ids.newUser])).rows[0].extension_seen_at;
  assert.equal(second.getTime(), first.getTime(), 'throttled to one write per 5 minutes');
  r = await call('POST', `/api/users/${ids.newUser}/resend-invite`);
  assert.equal(r.body.code, 'already_signed_in', 'the extension sign-in counts too');
  assert.equal((await call('POST', `/api/users/${ids.newUser}/resend-invite`, undefined, otherTok)).status, 404);
});

test('editing a member replaces their groups atomically, within the org', async () => {
  let r = await call('PATCH', `/api/users/${ids.emp}`, { name: 'Eve E', group_ids: [ids.g2] });
  assert.equal(r.status, 200);
  assert.equal(r.body.user.name, 'Eve E');
  let { rows } = await db.query('SELECT group_id FROM user_groups WHERE user_id = $1 ORDER BY group_id', [ids.emp]);
  assert.deepEqual(rows.map(x => x.group_id), [ids.g2]);
  r = await call('PATCH', `/api/users/${ids.emp}`, { group_ids: [ids.g1, ids.foreignGroup] });
  assert.equal(r.status, 400);
  ({ rows } = await db.query('SELECT group_id FROM user_groups WHERE user_id = $1', [ids.emp]));
  assert.deepEqual(rows.map(x => x.group_id), [ids.g2], 'unchanged after a rejected edit');
  r = await call('PATCH', `/api/users/${ids.owner}`, { group_ids: [ids.g1] });
  assert.equal(r.status, 200, 'groups are not ownership; the owner can be placed in groups');
});

test('admins reset a lost password: emailed or shown once, audited, owner protected, org scoped', async () => {
  await db.query(`UPDATE users SET password_reset_token = 'stale-link', password_reset_expires = NOW() + INTERVAL '1 hour' WHERE id = $1`, [ids.emp]);
  let r = await call('POST', `/api/users/${ids.emp}/reset-password`);
  assert.equal(r.status, 200);
  assert.equal(r.body.email, 'emp@u.test');
  assert.equal(r.body.emailSent, false, 'no email service in tests');
  assert.match(r.body.tempPassword, /^[A-HJ-NP-Za-km-np-z2-9]{14}$/);
  const { rows: [u] } = await db.query('SELECT password, password_needs_reset, password_reset_token FROM users WHERE id = $1', [ids.emp]);
  assert.ok(await bcrypt.compare(r.body.tempPassword, u.password));
  assert.equal(u.password_needs_reset, true, 'must choose a new password at next sign-in');
  assert.equal(u.password_reset_token, null, 'an older reset link stops working');
  const audit = await db.query(`SELECT user_id, resource_id FROM audit_logs WHERE event_type = 'user.password_reset' AND org_id = $1`, [orgId]);
  assert.deepEqual(audit.rows.map(a => [a.user_id, Number(a.resource_id)]), [[ids.owner, ids.emp]]);

  // A signed-in member can be reset (resend would refuse them).
  assert.equal((await call('POST', `/api/users/${ids.emp}/resend-invite`)).body.code, 'already_signed_in');

  // Only the owner can reset the owner.
  const adminTok = signToken({ userId: ids.newUser, email: 'new@u.test', orgId, role: 'admin' });
  await db.query(`UPDATE memberships SET role = 'admin' WHERE user_id = $1`, [ids.newUser]);
  r = await call('POST', `/api/users/${ids.owner}/reset-password`, undefined, adminTok);
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'owner_protected');
  assert.equal((await call('POST', `/api/users/${ids.owner}/reset-password`)).status, 200, 'the owner can reset themselves');

  assert.equal((await call('POST', `/api/users/${ids.otherAdmin}/reset-password`)).status, 404, 'another org');
  assert.equal((await call('POST', `/api/users/${ids.emp}/reset-password`, undefined, otherTok)).status, 404);
  assert.equal((await call('POST', `/api/users/${ids.newUser}/reset-password`, undefined, empTok)).status, 403);
  await db.query(`UPDATE users SET status = 'inactive' WHERE id = $1`, [ids.emp]);
  assert.equal((await call('POST', `/api/users/${ids.emp}/reset-password`)).body.code, 'user_inactive');
  await db.query(`UPDATE users SET status = 'active' WHERE id = $1`, [ids.emp]);
});
