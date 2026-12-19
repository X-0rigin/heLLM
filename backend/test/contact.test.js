// Contact form: messages are stored before the notification email (so a
// failed email loses nothing), and only platform owners can read them and mark
// them handled.
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { db, resetDb, startApp, count } = require('./helpers');
const { signToken } = require('../src/services/tokens');

let api, ownerTok, adminTok;

const call = async (method, path, body, t) => {
  const headers = { 'Content-Type': 'application/json' };
  if (t) headers.Authorization = `Bearer ${t}`;
  const r = await fetch(api.baseUrl + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};

const FORM = { name: ' Asha Rao ', email: 'Asha@Example.com', company: 'Acme', topic: 'Sales / demo', message: 'We would like a demo for 200 people.' };

before(async () => {
  await resetDb();
  api = await startApp();
  await db.withTransaction(async (c) => {
    const team = (await c.query(`INSERT INTO organisations (name) VALUES ('heLLM') RETURNING id`)).rows[0].id;
    const other = (await c.query(`INSERT INTO organisations (name) VALUES ('Customer') RETURNING id`)).rows[0].id;
    const owner = (await c.query(`INSERT INTO users (email, password, role, org_id, can_access_console) VALUES ('owner@hellm.test','x','admin',$1,true) RETURNING id`, [team])).rows[0].id;
    const admin = (await c.query(`INSERT INTO users (email, password, role, org_id, can_access_console) VALUES ('admin@customer.test','x','admin',$1,true) RETURNING id`, [other])).rows[0].id;
    await c.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1,$2,'owner'), ($3,$4,'owner')`, [owner, team, admin, other]);
    ownerTok = signToken({ userId: owner, email: 'owner@hellm.test', orgId: team, role: 'owner' });
    adminTok = signToken({ userId: admin, email: 'admin@customer.test', orgId: other, role: 'owner' });
  });
});
afterEach(() => { delete process.env.PLATFORM_OWNER_EMAILS; });
after(async () => { await api.close(); await db.pool.end(); });

test('a valid message is stored even though the notification email fails', async () => {
  // No RESEND_API_KEY in tests, so the email step throws.
  const r = await call('POST', '/api/contact', FORM);
  assert.equal(r.status, 200);
  const { rows } = await db.query('SELECT name, email, company, topic, message, handled_at FROM contact_messages');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'Asha Rao');
  assert.equal(rows[0].email, 'asha@example.com');
  assert.equal(rows[0].handled_at, null);
});

test('honeypot and invalid submissions store nothing', async () => {
  assert.equal((await call('POST', '/api/contact', { ...FORM, website: 'http://spam.test' })).status, 200);
  assert.equal((await call('POST', '/api/contact', { ...FORM, topic: 'Free money' })).status, 400);
  assert.equal(await count('contact_messages'), 1);
});

test('only platform owners can read messages', async () => {
  process.env.PLATFORM_OWNER_EMAILS = 'owner@hellm.test';
  assert.equal((await call('GET', '/api/owner/contact-messages', undefined, adminTok)).status, 404);
  assert.equal((await call('GET', '/api/owner/contact-messages')).status, 401);
  const r = await call('GET', '/api/owner/contact-messages', undefined, ownerTok);
  assert.equal(r.status, 200);
  assert.equal(r.body.open, 1);
  assert.equal(r.body.messages[0].email, 'asha@example.com');
  assert.equal(r.body.messages[0].company, 'Acme');
});

test('owners mark messages handled and reopen them; others cannot', async () => {
  process.env.PLATFORM_OWNER_EMAILS = 'owner@hellm.test';
  const id = (await db.query('SELECT id FROM contact_messages')).rows[0].id;
  assert.equal((await call('PATCH', `/api/owner/contact-messages/${id}`, { handled: true }, adminTok)).status, 404);
  assert.equal((await call('PATCH', `/api/owner/contact-messages/${id}`, { handled: 'yes' }, ownerTok)).status, 400);
  assert.equal((await call('PATCH', '/api/owner/contact-messages/999999', { handled: true }, ownerTok)).status, 404);

  const done = await call('PATCH', `/api/owner/contact-messages/${id}`, { handled: true }, ownerTok);
  assert.equal(done.status, 200);
  assert.ok(done.body.handled_at);
  assert.equal((await call('GET', '/api/owner/contact-messages', undefined, ownerTok)).body.open, 0);

  const reopened = await call('PATCH', `/api/owner/contact-messages/${id}`, { handled: false }, ownerTok);
  assert.equal(reopened.body.handled_at, null);
  assert.equal((await call('GET', '/api/owner/contact-messages', undefined, ownerTok)).body.open, 1);
});
