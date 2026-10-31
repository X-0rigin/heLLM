import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { installChrome, installFetch } from './helpers/chrome-stub.js';

const { KEYS } = await import('../src/lib/storage.js');
const { ensureEnrolled, backoffMinutes } = await import('../src/lib/enrol.js');
const { validApiBase, getApiBase } = await import('../src/lib/managed.js');
const device = await import('../src/lib/device.js');
const api = await import('../src/lib/api.js');

const managed = { enrolment_key: 'hellm_ek_abc' };
const OK = { status: 200, body: { token: 'enrolled-tok', auth_kind: 'enrolled', user: { id: 1, email: 'emp@corp.test', name: 'Emp' }, org: { id: 2, name: 'Corp' }, device: { claimed: true, rotate_device_id: false } } };

test('no managed key: enrolment does nothing and device registration still works', async () => {
  const { store } = installChrome();
  const calls = installFetch([{ status: 200, body: { token: 'dev', created: true, user: {}, org: {} } }]);
  assert.deepEqual(await ensureEnrolled(), { status: 'no_key' });
  assert.equal(calls.length, 0);
  assert.equal(await device.ensureRegistered(), 'dev');
  assert.match(calls[0].url, /devices\/register/);
  assert.equal(store.get(KEYS.AUTH_KIND), 'device');
});

test('an empty managed key counts as no key', async () => {
  installChrome({ managed: { enrolment_key: '  ' } });
  assert.deepEqual(await ensureEnrolled(), { status: 'no_key' });
});

test('managed key: posts key, profile email and device id, stores the enrolled token', async () => {
  const { store } = installChrome({ managed });
  const calls = installFetch([OK]);
  assert.equal((await ensureEnrolled()).status, 'enrolled');
  assert.match(calls[0].url, /\/auth\/enrol$/);
  assert.equal(calls[0].body.enrolment_key, 'hellm_ek_abc');
  assert.equal(calls[0].body.email, 'emp@corp.test');
  assert.equal(calls[0].body.device_id, store.get(KEYS.DEVICE_ID));
  assert.equal(store.get(KEYS.TOKEN), 'enrolled-tok');
  assert.equal(store.get(KEYS.AUTH_KIND), 'enrolled');
  assert.equal(store.get(KEYS.USER_ORG), 'Corp');
});

test('an existing password or enrolled session is kept; a device token is replaced and sent as proof', async () => {
  for (const kind of ['password', 'enrolled']) {
    const { store } = installChrome({ managed });
    store.set(KEYS.TOKEN, 't'); store.set(KEYS.AUTH_KIND, kind);
    const calls = installFetch([]);
    assert.equal((await ensureEnrolled()).status, 'skipped');
    assert.equal(calls.length, 0);
  }
  const { store } = installChrome({ managed });
  store.set(KEYS.TOKEN, 'dev-tok'); store.set(KEYS.AUTH_KIND, 'device');
  const calls = installFetch([OK]);
  assert.equal((await ensureEnrolled()).status, 'enrolled');
  assert.equal(calls[0].headers.Authorization, 'Bearer dev-tok');
  assert.equal(store.get(KEYS.AUTH_KIND), 'enrolled');
});

test('network failure backs off, exponentially with a cap, then succeeds', async () => {
  const { store } = installChrome({ managed });
  globalThis.fetch = async () => { throw new Error('offline'); };
  assert.deepEqual(await ensureEnrolled(), { status: 'retry', delayMinutes: 1 });
  assert.equal((await ensureEnrolled()).status, 'backoff', 'no request during the wait');
  store.set(KEYS.ENROL_STATE, { attempts: 1, next_at: 0 });
  assert.deepEqual(await ensureEnrolled(), { status: 'retry', delayMinutes: 2 });
  assert.equal(backoffMinutes(10), 60);
  store.set(KEYS.ENROL_STATE, { attempts: 2, next_at: 0 });
  installFetch([OK]);
  assert.equal((await ensureEnrolled()).status, 'enrolled');
  assert.equal(store.has(KEYS.ENROL_STATE), false);
});

test('429 and 5xx retry', async () => {
  for (const status of [429, 503]) {
    installChrome({ managed });
    installFetch([{ status, body: { code: 'x' } }]);
    assert.equal((await ensureEnrolled()).status, 'retry');
  }
});

test('403 stops until reset, and never falls back to an anonymous device', async () => {
  const { store } = installChrome({ managed });
  const calls = installFetch([{ status: 403, body: { code: 'enrol_unknown_email' } }]);
  assert.deepEqual(await ensureEnrolled(), { status: 'stopped', code: 'enrol_unknown_email' });
  assert.deepEqual(await ensureEnrolled(), { status: 'stopped', code: 'enrol_unknown_email' });
  assert.equal(calls.length, 1);
  await assert.rejects(device.ensureRegistered(), (e) => e.code === 'managed_enrolment_pending');
  await assert.rejects(api.getContext('c'), (e) => e.code === 'enrol_unknown_email');
  assert.equal(calls.length, 1, 'no register and no further enrol');
  assert.equal(store.has(KEYS.TOKEN), false);
  installFetch([OK]);
  assert.equal((await ensureEnrolled({ reset: true })).status, 'enrolled');
});

test('no profile email stops without calling the API', async () => {
  installChrome({ managed, email: '' });
  const calls = installFetch([]);
  assert.deepEqual(await ensureEnrolled(), { status: 'stopped', code: 'no_profile_email' });
  assert.equal(calls.length, 0);
});

test('a lost device proof rotates the id and retries once; a rotate answer rotates after storing', async () => {
  const { store } = installChrome({ managed });
  store.set(KEYS.DEVICE_ID, 'old');
  const calls = installFetch([{ status: 400, body: { code: 'device_token_required' } }, OK]);
  assert.equal((await ensureEnrolled()).status, 'enrolled');
  assert.equal(calls[0].body.device_id, 'old');
  assert.notEqual(calls[1].body.device_id, 'old');

  const b = installChrome({ managed });
  b.store.set(KEYS.DEVICE_ID, 'old');
  installFetch([{ status: 200, body: { ...OK.body, device: { claimed: false, rotate_device_id: true } } }]);
  assert.equal((await ensureEnrolled()).status, 'enrolled');
  assert.notEqual(b.store.get(KEYS.DEVICE_ID), 'old');
});

test('authedFetch enrols when there is no token, and renews an expired enrolled token', async () => {
  installChrome({ managed });
  let calls = installFetch([OK, { status: 200, body: { id: 'c' } }]);
  await api.getContext('c');
  assert.equal(calls[1].headers.Authorization, 'Bearer enrolled-tok');

  const { store } = installChrome({ managed });
  store.set(KEYS.TOKEN, 'stale'); store.set(KEYS.AUTH_KIND, 'enrolled');
  calls = installFetch([{ status: 401, body: { code: 'token_invalid' } }, OK, { status: 200, body: { id: 'c' } }]);
  assert.deepEqual(await api.getContext('c'), { id: 'c' });
  assert.match(calls[1].url, /auth\/enrol/);
  assert.equal(store.get(KEYS.TOKEN), 'enrolled-tok');
});

test('a revoked key ends the enrolled session', async () => {
  const { store } = installChrome({ managed });
  store.set(KEYS.TOKEN, 'stale'); store.set(KEYS.AUTH_KIND, 'enrolled');
  installFetch([{ status: 401, body: { code: 'enrolment_revoked' } }, { status: 403, body: { code: 'enrol_invalid_key' } }]);
  await assert.rejects(api.getContext('c'));
  assert.equal(store.has(KEYS.TOKEN), false);
});

test('managed api_base must be https or localhost', async () => {
  assert.equal(validApiBase('https://api.corp.test/api/'), 'https://api.corp.test/api');
  assert.equal(validApiBase('http://localhost:3000/api'), 'http://localhost:3000/api');
  assert.equal(validApiBase('http://evil.test/api'), null);
  assert.equal(validApiBase('nope'), null);
  installChrome({ managed: { api_base: 'https://api.corp.test/api' } });
  assert.equal(await getApiBase(), 'https://api.corp.test/api');
  installChrome({ managed: { api_base: 'http://evil.test' } });
  assert.equal(await getApiBase(), 'http://localhost:3000/api');
});

test('the manifest references a schema declaring both policy keys', () => {
  const src = path.join(import.meta.dirname, '..', 'src');
  const manifest = JSON.parse(readFileSync(path.join(src, 'manifest.json'), 'utf8'));
  assert.equal(manifest.storage.managed_schema, 'schema.json');
  const schema = JSON.parse(readFileSync(path.join(src, 'schema.json'), 'utf8'));
  assert.deepEqual(Object.keys(schema.properties).sort(), ['api_base', 'enrolment_key']);
});
