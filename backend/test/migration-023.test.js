const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { db, resetDb } = require('./helpers');
const SQL = fs.readFileSync(path.join(__dirname, '..', 'src', 'migrations', '023_users_identity.sql'), 'utf8');

let orgId;
before(async () => {
  await resetDb();
  orgId = (await db.query(`INSERT INTO organisations (name) VALUES ('Org') RETURNING id`)).rows[0].id;
});
after(() => db.pool.end());

test('auth_kind defaults to password and is constrained', async () => {
  const { rows } = await db.query(
    `INSERT INTO users (email, password, org_id) VALUES ('p@t.test', 'x', $1) RETURNING auth_kind, role`, [orgId]
  );
  assert.equal(rows[0].auth_kind, 'password');
  assert.equal(rows[0].role, 'employee', 'users.role default is employee, no longer admin');
  await assert.rejects(
    db.query(`INSERT INTO users (email, password, org_id, auth_kind) VALUES ('q@t.test', 'x', $1, 'robot')`, [orgId]),
    (e) => e.code === '23514'
  );
});

test('device identities may have no password; password identities must', async () => {
  const { rows } = await db.query(
    `INSERT INTO users (email, org_id, auth_kind) VALUES ('device-abc@anonymous.hellm.invalid', $1, 'device') RETURNING password`, [orgId]
  );
  assert.equal(rows[0].password, null);
  await assert.rejects(
    db.query(`INSERT INTO users (email, org_id) VALUES ('nopw@t.test', $1)`, [orgId]),
    (e) => e.code === '23514'
  );
});

test('users.org_id now RESTRICTs organisation deletion', async () => {
  await assert.rejects(
    db.query(`DELETE FROM organisations WHERE id = $1`, [orgId]),
    (e) => e.code === '23503'
  );
  const { rows } = await db.query(
    `SELECT confdeltype FROM pg_constraint WHERE conname = 'users_org_id_fkey'`
  );
  assert.equal(rows[0].confdeltype, 'r');
});

test('re-running 023 is a no-op: still exactly one RESTRICT FK on users.org_id', async () => {
  await db.query(SQL);
  const { rows } = await db.query(
    `SELECT conname, confdeltype FROM pg_constraint
      WHERE conrelid = 'users'::regclass AND confrelid = 'organisations'::regclass AND contype = 'f'`
  );
  assert.deepEqual(rows, [{ conname: 'users_org_id_fkey', confdeltype: 'r' }]);
});
