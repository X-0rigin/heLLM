const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { db, resetDb } = require('./helpers');

before(resetDb);
after(() => db.pool.end());

test('withTransaction commits when fn resolves and returns its value', async () => {
  const result = await db.withTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO organisations (name) VALUES ('tx-commit') RETURNING id`
    );
    return rows[0].id;
  });
  assert.equal(typeof result, 'number');
  const { rows } = await db.query(`SELECT id FROM organisations WHERE name = 'tx-commit'`);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, result);
});

test('withTransaction rolls back every write when fn throws, and rethrows', async () => {
  const boom = new Error('boom');
  await assert.rejects(
    db.withTransaction(async (client) => {
      await client.query(`INSERT INTO organisations (name) VALUES ('tx-rollback')`);
      await client.query(`INSERT INTO organisations (name) VALUES ('tx-rollback-2')`);
      throw boom;
    }),
    (err) => err === boom
  );
  const { rows } = await db.query(`SELECT 1 FROM organisations WHERE name LIKE 'tx-rollback%'`);
  assert.equal(rows.length, 0);
});

test('withTransaction rolls back when a statement fails (constraint violation)', async () => {
  await assert.rejects(
    db.withTransaction(async (client) => {
      await client.query(`INSERT INTO organisations (name) VALUES ('tx-constraint')`);
      // plan is CHECKed since migration 020
      await client.query(`INSERT INTO organisations (name, plan) VALUES ('tx-constraint-bad', 'bogus')`);
    }),
    (err) => err.code === '23514'
  );
  const { rows } = await db.query(`SELECT 1 FROM organisations WHERE name LIKE 'tx-constraint%'`);
  assert.equal(rows.length, 0);
});

test('withTransaction releases the client on success and on failure', async () => {
  const before = db.pool.totalCount - db.pool.idleCount; // clients currently checked out
  await db.withTransaction(async (c) => c.query('SELECT 1'));
  await db.withTransaction(async () => { throw new Error('x'); }).catch(() => {});
  const after = db.pool.totalCount - db.pool.idleCount;
  assert.equal(after, before);
});
