const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const { db, resetDb, count } = require('./helpers');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'create-admin.js');

// Runs the script as an operator would; resolves { code, stdout, stderr }.
function runScript(env) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [SCRIPT],
      { env: { ...process.env, ...env }, timeout: 60_000 },
      (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr })
    );
  });
}

before(resetDb);
after(() => db.pool.end());

test('refuses to run without ADMIN_PASSWORD and writes nothing', async () => {
  const r = await runScript({ ADMIN_EMAIL: 'boot@example.com', ADMIN_PASSWORD: '' });
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, /ADMIN_PASSWORD is required/);
  assert.equal(await count('users'), 0);
});

test('bootstraps organisation, admin and default policy in one transaction', async () => {
  const r = await runScript({
    ADMIN_EMAIL: 'Boot@Example.com',
    ADMIN_PASSWORD: 'first-password',
    ADMIN_ORG_NAME: 'Boot Org',
  });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Admin created/);

  const { rows: users } = await db.query(`SELECT * FROM users WHERE email = 'boot@example.com'`);
  assert.equal(users.length, 1);
  assert.equal(users[0].role, 'admin');
  assert.equal(users[0].can_access_console, true);
  const orgId = users[0].org_id;
  const { rows: ms } = await db.query(`SELECT role FROM memberships WHERE user_id = $1 AND org_id = $2`, [users[0].id, orgId]);
  assert.equal(ms[0]?.role, 'owner');
  const { rows: orgs } = await db.query(`SELECT * FROM organisations WHERE id = $1`, [orgId]);
  assert.equal(orgs[0].name, 'Boot Org');
  assert.equal(orgs[0].admin_email, 'boot@example.com');
  assert.ok(await count('rules', 'WHERE org_id = $1', [orgId]) > 0);
  assert.ok(await count('llms', 'WHERE org_id = $1', [orgId]) > 0);
  assert.equal(await count('settings', 'WHERE org_id = $1', [orgId]), 1);
});

test('re-keys an existing admin, revokes reset tokens, creates no new organisation', async () => {
  await db.query(
    `UPDATE users SET password_reset_token = 'tok', password_reset_expires = NOW() + INTERVAL '1 hour'
      WHERE email = 'boot@example.com'`
  );
  const orgsBefore = await count('organisations');
  const r = await runScript({ ADMIN_EMAIL: 'boot@example.com', ADMIN_PASSWORD: 'second-password' });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Existing user updated/);

  const { rows } = await db.query(`SELECT * FROM users WHERE email = 'boot@example.com'`);
  assert.equal(await bcrypt.compare('second-password', rows[0].password), true);
  assert.equal(rows[0].password_reset_token, null);
  assert.equal(rows[0].password_reset_expires, null);
  assert.equal(await count('organisations'), orgsBefore);
  // re-key never demotes an owner
  const { rows: ms } = await db.query(`SELECT role FROM memberships WHERE user_id = $1`, [rows[0].id]);
  assert.equal(ms[0].role, 'owner');
});

test('refuses to promote an existing non-admin unless ADMIN_PROMOTE=1', async () => {
  const { rows } = await db.query(`SELECT org_id FROM users WHERE email = 'boot@example.com'`);
  await db.query(
    `INSERT INTO users (email, password, role, org_id) VALUES ('emp@example.com', 'x', 'employee', $1)`,
    [rows[0].org_id]
  );

  const refused = await runScript({ ADMIN_EMAIL: 'emp@example.com', ADMIN_PASSWORD: 'whatever-123' });
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /Refusing to promote/);
  let emp = (await db.query(`SELECT role, password FROM users WHERE email = 'emp@example.com'`)).rows[0];
  assert.equal(emp.role, 'employee');
  assert.equal(emp.password, 'x');

  const promoted = await runScript({ ADMIN_EMAIL: 'emp@example.com', ADMIN_PASSWORD: 'whatever-123', ADMIN_PROMOTE: '1' });
  assert.equal(promoted.code, 0, promoted.stderr);
  emp = (await db.query(`SELECT id, role, can_access_console FROM users WHERE email = 'emp@example.com'`)).rows[0];
  assert.equal(emp.role, 'admin');
  assert.equal(emp.can_access_console, true);
  const { rows: ms2 } = await db.query(`SELECT role FROM memberships WHERE user_id = $1`, [emp.id]);
  assert.equal(ms2[0].role, 'admin');
});
