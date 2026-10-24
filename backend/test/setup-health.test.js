const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { db, resetDb, startApp, count } = require('./helpers');

let api;
before(async () => {
  await resetDb();
  api = await startApp();
});
after(async () => {
  await api.close();
  await db.pool.end();
});

// app.js trusts one proxy hop, so X-Forwarded-For sets req.ip. Each test uses its own
// address so the real per-IP limiters (5 setup calls/hour, 60 health calls/minute)
// stay active yet never bleed between tests.
let ipCounter = 0;
const nextIp = () => `10.0.0.${++ipCounter}`;

const get = (path, ip) => fetch(api.baseUrl + path, { headers: { 'X-Forwarded-For': ip } });

const post = (path, body, ip = nextIp()) =>
  fetch(api.baseUrl + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
    body: JSON.stringify(body),
  });

test('GET /api/health reports the database and returns 200 when it answers', async () => {
  const res = await get('/api/health', nextIp());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.db.ok, true);
  assert.equal(typeof body.db.latency_ms, 'number');
});

test('GET /api/health returns 503 degraded when the database query fails', async () => {
  const original = db.query;
  db.query = async () => { throw new Error('simulated outage'); };
  try {
    const res = await get('/api/health', nextIp());
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.status, 'degraded');
    assert.equal(body.db.ok, false);
  } finally {
    db.query = original;
  }
});

test('GET /api/health is rate limited per IP', async () => {
  const ip = nextIp();
  let last;
  for (let i = 0; i < 61; i++) last = await get('/api/health', ip);
  assert.equal(last.status, 429);
  // Other clients are unaffected
  assert.equal((await get('/api/health', nextIp())).status, 200);
});

test('GET /health stays a static 200', async () => {
  const res = await fetch(api.baseUrl + '/health');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ok' });
});

test('POST /api/setup rejects a wrong secret and writes nothing', async () => {
  const res = await post('/api/setup', { secret: 'nope', email: 'a@example.com', password: 'password123' });
  assert.equal(res.status, 401);
  assert.equal(await count('users'), 0);
  assert.equal(await count('organisations'), 0);
});

test('POST /api/setup rejects a malformed email before writing anything', async () => {
  const res = await post('/api/setup', { secret: process.env.SETUP_SECRET, email: 'root', password: 'password123' });
  assert.equal(res.status, 400);
  const reserved = await post('/api/setup', { secret: process.env.SETUP_SECRET, email: 'd@anonymous.hellm.invalid', password: 'password123' });
  assert.equal(reserved.status, 400);
  assert.equal(await count('organisations'), 0);
});

test('POST /api/setup creates organisation, admin and default policy together', async () => {
  const res = await post('/api/setup', {
    secret: process.env.SETUP_SECRET,
    email: 'Admin@Example.com',
    password: 'password123',
    org_name: 'Acme',
  });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.success, true);
  assert.equal(body.email, 'admin@example.com');

  const { rows: users } = await db.query('SELECT * FROM users');
  assert.equal(users.length, 1);
  const admin = users[0];
  assert.equal(admin.role, 'admin');
  assert.equal(admin.can_access_console, true);
  assert.equal(admin.org_id, body.org_id);

  const { rows: orgs } = await db.query('SELECT * FROM organisations WHERE id = $1', [body.org_id]);
  assert.equal(orgs.length, 1);
  assert.equal(orgs[0].name, 'Acme');
  assert.equal(orgs[0].admin_email, 'admin@example.com');
  assert.equal(orgs[0].kind, 'team');      // migration 020 default
  assert.equal(orgs[0].plan, 'enterprise');

  // Owner membership created in the same transaction
  const { rows: ms } = await db.query('SELECT role FROM memberships WHERE user_id = $1 AND org_id = $2', [admin.id, body.org_id]);
  assert.equal(ms[0]?.role, 'owner');

  // Seeded inside the same transaction
  assert.ok(await count('rules', 'WHERE org_id = $1', [body.org_id]) > 0);
  assert.ok(await count('llms',  'WHERE org_id = $1', [body.org_id]) > 0);
  assert.equal(await count('settings', 'WHERE org_id = $1', [body.org_id]), 1);
});

test('POST /api/setup is one-time: a second call is 409 and writes nothing', async () => {
  const orgsBefore = await count('organisations');
  const res = await post('/api/setup', {
    secret: process.env.SETUP_SECRET,
    email: 'second@example.com',
    password: 'password123',
  });
  assert.equal(res.status, 409);
  assert.equal(await count('organisations'), orgsBefore);
  assert.equal(await count('users'), 1);
});

test('POST /api/setup serialises concurrent calls: exactly one succeeds', async () => {
  await resetDb();
  const ip = nextIp(); // same client, three racing requests
  const results = await Promise.all(
    ['one@example.com', 'two@example.com', 'three@example.com'].map((email) =>
      post('/api/setup', { secret: process.env.SETUP_SECRET, email, password: 'password123' }, ip)
    )
  );
  const statuses = results.map((r) => r.status).sort();
  assert.deepEqual(statuses, [200, 409, 409]);
  assert.equal(await count('organisations'), 1);
  assert.equal(await count('users'), 1);
});

test('POST /api/setup rolls back the organisation when the user insert fails', async () => {
  // Fresh DB with a non-admin user holding the email: the org INSERT succeeds, the
  // user INSERT hits the UNIQUE(email) violation, and the whole transaction must go.
  await resetDb();
  await db.withTransaction(async (c) => {
    const { rows } = await c.query(`INSERT INTO organisations (name) VALUES ('Existing') RETURNING id`);
    await c.query(
      `INSERT INTO users (email, password, role, org_id) VALUES ('taken@example.com', 'x', 'employee', $1)`,
      [rows[0].id]
    );
  });
  const orgsBefore = await count('organisations');

  const res = await post('/api/setup', {
    secret: process.env.SETUP_SECRET,
    email: 'taken@example.com',
    password: 'password123',
  });
  assert.equal(res.status, 409);
  assert.equal(await count('organisations'), orgsBefore);
  assert.equal(await count('users'), 1);
});
