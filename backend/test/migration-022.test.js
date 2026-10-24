// Migration 022 backfills memberships from (users.org_id, users.role). The runner
// has already applied it to the test database; the backfill is idempotent, so the
// test builds the production-like cases and executes the SQL again.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { db, resetDb } = require('./helpers');

const SQL = fs.readFileSync(path.join(__dirname, '..', 'src', 'migrations', '022_memberships.sql'), 'utf8');

const roleOf = async (email) =>
  (await db.query(
    `SELECT m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = $1`, [email]
  )).rows[0]?.role ?? null;

before(async () => {
  await resetDb();
  await db.withTransaction(async (c) => {
    const org = async (name, adminEmail) =>
      (await c.query(`INSERT INTO organisations (name, admin_email) VALUES ($1, $2) RETURNING id`, [name, adminEmail])).rows[0].id;
    const user = async (email, role, orgId, extra = {}) =>
      c.query(
        `INSERT INTO users (email, password, role, org_id, status, created_at)
         VALUES ($1, 'x', $2, $3, $4, $5)`,
        [email, role, orgId, extra.status ?? 'active', extra.createdAt ?? new Date()]
      );

    // Org A: signup admin still admin → owner; another admin stays admin; manager,
    // employee copy; an unknown role degrades to employee.
    const a = await org('A', 'owner@a.test');
    await user('owner@a.test', 'admin', a);
    await user('admin2@a.test', 'admin', a);
    await user('mgr@a.test', 'manager', a);
    await user('emp@a.test', 'employee', a);
    await user('weird@a.test', 'superuser', a);

    // Org B: the admin_email account was demoted to employee → NOT re-promoted.
    // Oldest admin is inactive, so the next active admin becomes owner.
    const b = await org('B', 'demoted@b.test');
    await user('demoted@b.test', 'employee', b);
    await user('old-inactive@b.test', 'admin', b, { status: 'inactive', createdAt: new Date('2025-01-01') });
    await user('active1@b.test', 'admin', b, { createdAt: new Date('2025-06-01') });
    await user('active2@b.test', 'admin', b, { createdAt: new Date('2025-07-01') });

    // Org C: no admin at all → no owner, nothing breaks.
    const cId = await org('C', null);
    await user('only@c.test', 'employee', cId);
  });
});
after(() => db.pool.end());

test('backfills one membership per user with the documented role mapping', async () => {
  await db.query(SQL);

  assert.equal(await roleOf('owner@a.test'), 'owner');
  assert.equal(await roleOf('admin2@a.test'), 'admin');
  assert.equal(await roleOf('mgr@a.test'), 'manager');
  assert.equal(await roleOf('emp@a.test'), 'employee');
  assert.equal(await roleOf('weird@a.test'), 'employee');

  assert.equal(await roleOf('demoted@b.test'), 'employee');
  assert.equal(await roleOf('old-inactive@b.test'), 'admin');
  assert.equal(await roleOf('active1@b.test'), 'owner');
  assert.equal(await roleOf('active2@b.test'), 'admin');

  assert.equal(await roleOf('only@c.test'), 'employee');

  const { rows } = await db.query(
    `SELECT (SELECT COUNT(*)::int FROM users) AS users, (SELECT COUNT(*)::int FROM memberships) AS memberships`
  );
  assert.equal(rows[0].memberships, rows[0].users);
});

test('is idempotent and never creates a second owner', async () => {
  await db.query(SQL);
  const { rows } = await db.query(
    `SELECT org_id, COUNT(*) FILTER (WHERE role = 'owner')::int AS owners FROM memberships GROUP BY org_id ORDER BY org_id`
  );
  assert.deepEqual(rows.map((r) => r.owners), [1, 1, 0]);
});

test('the role CHECK rejects values outside the vocabulary', async () => {
  const { rows } = await db.query(`SELECT u.id, u.org_id FROM users u WHERE email = 'only@c.test'`);
  await assert.rejects(
    db.query(`UPDATE memberships SET role = 'member' WHERE user_id = $1`, [rows[0].id]),
    (err) => err.code === '23514'
  );
});
