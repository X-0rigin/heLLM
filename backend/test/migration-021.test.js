// Migration 021 removes the three fixture accounts seeded by 011. The runner has
// already applied it to the test database; the file is idempotent, so the test
// recreates the fixtures plus look-alikes and executes the SQL again.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { db, resetDb, count } = require('./helpers');

const SQL = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'migrations', '021_remove_011_fixture_accounts.sql'),
  'utf8'
);
const SEED_HASH = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

let orgId;
let ids = {};

before(async () => {
  await resetDb();
  await db.withTransaction(async (c) => {
    orgId = (await c.query(`INSERT INTO organisations (name) VALUES ('Legacy') RETURNING id`)).rows[0].id;

    const insertUser = async (email, password = SEED_HASH, role = 'employee') =>
      (await c.query(
        `INSERT INTO users (email, password, role, org_id) VALUES ($1, $2, $3, $4) RETURNING id`,
        [email, password, role, orgId]
      )).rows[0].id;

    // The three fixtures (one with a changed password: still a fixture by address)
    ids.alice = await insertUser('alice@acme.com');
    ids.bob   = await insertUser('bob@acme.com', '$2a$10$differenthashdifferenthashdifferenthashdifferentha');
    ids.carol = await insertUser('carol@acme.com');
    // Must survive: same domain, different local part; a prefix/suffix look-alike;
    // and a real admin.
    ids.dave   = await insertUser('dave@acme.com');
    ids.alice2 = await insertUser('alice@acme.com.example');
    ids.admin  = await insertUser('admin@legacy.example', '$2a$10$x', 'admin');

    const group = (await c.query(
      `INSERT INTO groups (name, org_id) VALUES ('Engineering', $1) RETURNING id`, [orgId]
    )).rows[0].id;
    for (const id of [ids.alice, ids.dave]) {
      await c.query(`INSERT INTO user_groups (user_id, group_id) VALUES ($1, $2)`, [id, group]);
    }

    for (const email of ['alice@acme.com', 'bob@acme.com', 'dave@acme.com', 'alice@acme.com.example']) {
      await c.query(
        `INSERT INTO violations (org_id, keyword, action, user_email) VALUES ($1, 'x', 'warn', $2)`,
        [orgId, email]
      );
    }

    await c.query(
      `INSERT INTO rules (org_id, keyword, action, scope, scope_id) VALUES ($1, 'k1', 'warn', 'user', $2), ($1, 'k2', 'warn', 'user', $3), ($1, 'k3', 'warn', 'org', NULL)`,
      [orgId, ids.carol, ids.dave]
    );
  });
});
after(() => db.pool.end());

test('removes exactly the seeded addresses and everything referencing them', async () => {
  await db.query(SQL);

  const { rows } = await db.query(`SELECT email FROM users ORDER BY email`);
  assert.deepEqual(rows.map((r) => r.email), [
    'admin@legacy.example',
    'alice@acme.com.example',
    'dave@acme.com',
  ]);

  const { rows: v } = await db.query(`SELECT user_email FROM violations ORDER BY user_email`);
  assert.deepEqual(v.map((r) => r.user_email), ['alice@acme.com.example', 'dave@acme.com']);

  const { rows: ug } = await db.query(`SELECT user_id FROM user_groups`);
  assert.deepEqual(ug.map((r) => r.user_id), [ids.dave]);

  const { rows: r } = await db.query(`SELECT keyword FROM rules ORDER BY keyword`);
  assert.deepEqual(r.map((x) => x.keyword), ['k2', 'k3']);

  // Groups and the organisation itself are untouched
  assert.equal(await count('groups'), 1);
  assert.equal(await count('organisations'), 1);
});

test('is idempotent: a second run changes nothing', async () => {
  const before = [await count('users'), await count('violations'), await count('rules'), await count('user_groups')];
  await db.query(SQL);
  const after = [await count('users'), await count('violations'), await count('rules'), await count('user_groups')];
  assert.deepEqual(after, before);
});
