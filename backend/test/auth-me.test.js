const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { db, resetDb, startApp } = require('./helpers');

let api;
let token;
before(async () => {
  await resetDb();
  api = await startApp();

  const { userId, orgId } = await db.withTransaction(async (c) => {
    const org = await c.query(`INSERT INTO organisations (name) VALUES ('Me Org') RETURNING id`);
    const user = await c.query(
      `INSERT INTO users (email, password, role, org_id, can_access_console)
       VALUES ('me@example.com', $1, 'admin', $2, true) RETURNING id`,
      [await bcrypt.hash('right-password', 10), org.rows[0].id]
    );
    return { userId: user.rows[0].id, orgId: org.rows[0].id };
  });
  token = jwt.sign(
    { id: userId, email: 'me@example.com', role: 'admin', org_id: orgId, can_access_console: true },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
});
after(async () => {
  await api.close();
  await db.pool.end();
});

const patchMe = (body, auth = `Bearer ${token}`) =>
  fetch(api.baseUrl + '/api/auth/me', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: auth },
    body: JSON.stringify(body),
  });

test('PATCH /api/auth/me with a wrong current password is 400, not 401', async () => {
  // Clients (extension 2.2.0) sign the user out on any 401/403, so a form error
  // must never be reported with an auth status.
  const res = await patchMe({ current_password: 'wrong', new_password: 'another-password' });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.error, 'Current password is incorrect');
});

test('PATCH /api/auth/me with the right current password updates it', async () => {
  const res = await patchMe({ current_password: 'right-password', new_password: 'another-password' });
  assert.equal(res.status, 200);
  const { rows } = await db.query(`SELECT password FROM users WHERE email = 'me@example.com'`);
  assert.equal(await bcrypt.compare('another-password', rows[0].password), true);
});

test('PATCH /api/auth/me with an invalid token is still 401', async () => {
  const res = await patchMe({ name: 'x' }, 'Bearer not-a-token');
  assert.equal(res.status, 401);
});
