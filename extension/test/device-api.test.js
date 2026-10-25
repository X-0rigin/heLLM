// Device registration and the authed client, against stubbed chrome.storage
// and fetch. Modules are imported once; each test resets the store and the
// fetch queue.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installChrome, installFetch } from './helpers/chrome-stub.js';

let chromeStub;
beforeEach(() => { chromeStub = installChrome(); });

const { KEYS } = await import('../src/lib/storage.js');
const device = await import('../src/lib/device.js');
const api = await import('../src/lib/api.js');

const REGISTER_OK = { status: 200, body: { token: 'dev-token', created: true, user: { id: 1, email: 'device-aa@anonymous.hellm.invalid', name: 'Anonymous device aa' }, org: { id: 9, name: 'ws', plan: 'free', kind: 'personal', role: 'owner' } } };
const UUID_RE = /^[0-9a-f-]{36}$/;

test('first run: generates a device id, registers, stores the device token', async () => {
  const calls = installFetch([REGISTER_OK]);
  const token = await device.ensureRegistered();
  assert.equal(token, 'dev-token');
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/devices\/register$/);
  assert.match(calls[0].body.device_id, UUID_RE);
  assert.equal(calls[0].body.extension_version, '2.3.0');
  assert.equal(chromeStub.store.get(KEYS.TOKEN), 'dev-token');
  assert.equal(chromeStub.store.get(KEYS.AUTH_KIND), 'device');
  assert.equal(chromeStub.store.get(KEYS.DEVICE_ID), calls[0].body.device_id);
  assert.equal(chromeStub.store.get(KEYS.USER_ORG), 'ws');
});

test('a stored token is kept; registration is not repeated', async () => {
  chromeStub.store.set(KEYS.TOKEN, 'existing');
  chromeStub.store.set(KEYS.AUTH_KIND, 'password');
  const calls = installFetch([]);
  assert.equal(await device.ensureRegistered(), 'existing');
  assert.equal(calls.length, 0);
});

test('the device id is stable across registrations and rotates on demand', async () => {
  installFetch([REGISTER_OK, REGISTER_OK]);
  await device.ensureRegistered();
  const first = chromeStub.store.get(KEYS.DEVICE_ID);
  chromeStub.store.delete(KEYS.TOKEN);
  await device.ensureRegistered();
  assert.equal(chromeStub.store.get(KEYS.DEVICE_ID), first);
  const rotated = await device.rotateDeviceId();
  assert.notEqual(rotated, first);
  assert.equal(chromeStub.store.get(KEYS.DEVICE_ID), rotated);
});

test('concurrent registrations share one request', async () => {
  const calls = installFetch([REGISTER_OK]);
  const [a, b, c] = await Promise.all([device.ensureRegistered(), device.ensureRegistered(), device.ensureRegistered()]);
  assert.equal(calls.length, 1);
  assert.deepEqual([a, b, c], ['dev-token', 'dev-token', 'dev-token']);
});

test('login_required (claimed device): no token stored, auth error recorded, error surfaced', async () => {
  installFetch([{ status: 401, body: { error: 'Sign in to continue', code: 'login_required' } }]);
  await assert.rejects(device.ensureRegistered(), (e) => e instanceof device.RegisterError && e.code === 'login_required');
  assert.equal(chromeStub.store.has(KEYS.TOKEN), false);
  assert.equal(chromeStub.store.get(KEYS.AUTH_ERROR).code, 'login_required');
});

test('a terminal 403 blocks further automatic registration until the id rotates', async () => {
  const calls = installFetch([{ status: 403, body: { error: 'revoked', code: 'device_revoked' } }]);
  await assert.rejects(device.ensureRegistered(), (e) => e.code === 'device_revoked');
  assert.deepEqual(Object.keys(chromeStub.store.get(KEYS.DEVICE_BLOCKED)).sort(), ['at', 'code']);
  await assert.rejects(device.ensureRegistered(), (e) => e.message === 'device_blocked');
  assert.equal(calls.length, 1, 'no second POST while blocked');
  await device.rotateDeviceId();
  installFetch([REGISTER_OK]);
  assert.equal(await device.ensureRegistered(), 'dev-token');
});

test('authedFetch renews a device token once on 401 and retries', async () => {
  chromeStub.store.set(KEYS.TOKEN, 'stale');
  chromeStub.store.set(KEYS.AUTH_KIND, 'device');
  const calls = installFetch([
    { status: 401, body: { error: 'expired', code: 'token_invalid' } },
    REGISTER_OK,
    { status: 201, body: { id: 'ctx-1' } },
  ]);
  const out = await api.createContext({ source_platform: 'claude', raw_content: { version: '1.0' } });
  assert.deepEqual(out, { id: 'ctx-1' });
  assert.equal(calls.length, 3);
  assert.equal(calls[0].headers.Authorization, 'Bearer stale');
  assert.match(calls[1].url, /devices\/register/);
  assert.equal(calls[2].headers.Authorization, 'Bearer dev-token');
});

test('authedFetch ends the session (no retry) on 401 for a password token, on login_required, and on any 403', async () => {
  for (const [kind, status, code] of [['password', 401, 'token_invalid'], ['device', 401, 'login_required'], ['device', 403, 'device_revoked']]) {
    chromeStub = installChrome();
    chromeStub.store.set(KEYS.TOKEN, 't');
    chromeStub.store.set(KEYS.AUTH_KIND, kind);
    const calls = installFetch([{ status, body: { error: 'nope', code } }]);
    await assert.rejects(api.createTransfer({ context_id: 'c', source_platform: 'claude', target_platform: 'gemini', status: 'success' }),
      (e) => e instanceof api.BackendError && e.status === status && e.code === code, `${kind}/${code}`);
    assert.equal(calls.length, 1, `${kind}/${code}: no retry`);
    assert.equal(chromeStub.store.has(KEYS.TOKEN), false);
    assert.equal(chromeStub.store.get(KEYS.AUTH_ERROR).code, code);
  }
});

test('authedFetch keeps the session on a route-level 403 such as carry_disabled or forbidden', async () => {
  for (const code of ['carry_disabled', 'forbidden']) {
    chromeStub = installChrome();
    chromeStub.store.set(KEYS.TOKEN, 't');
    chromeStub.store.set(KEYS.AUTH_KIND, 'password');
    const calls = installFetch([{ status: 403, body: { error: 'nope', code } }]);
    await assert.rejects(api.createContext({ source_platform: 'claude', raw_content: {} }),
      (e) => e instanceof api.BackendError && e.status === 403 && e.code === code, code);
    assert.equal(calls.length, 1);
    assert.equal(chromeStub.store.get(KEYS.TOKEN), 't', `${code}: token kept`);
    assert.equal(chromeStub.store.has(KEYS.AUTH_ERROR), false, `${code}: no auth error recorded`);
  }
  // a 403 without any code is treated as an identity failure (legacy servers)
  chromeStub = installChrome();
  chromeStub.store.set(KEYS.TOKEN, 't');
  installFetch([{ status: 403, body: { error: 'nope' } }]);
  await assert.rejects(api.createContext({ source_platform: 'claude', raw_content: {} }));
  assert.equal(chromeStub.store.has(KEYS.TOKEN), false);
});

test('authedFetch registers first when no token is stored, and surfaces non-auth errors with status and code', async () => {
  const calls = installFetch([REGISTER_OK, { status: 400, body: { error: 'bad', code: 'validation_failed' } }]);
  await assert.rejects(api.createContext({ source_platform: 'x', raw_content: {} }),
    (e) => e.status === 400 && e.code === 'validation_failed' && /backend_400: bad/.test(e.message));
  assert.equal(calls.length, 2);
  assert.equal(calls[1].headers.Authorization, 'Bearer dev-token');
  assert.equal(calls[1].headers['Content-Type'], 'application/json');
});

test('createTransfer omits error_message when absent and getContext encodes the id', async () => {
  chromeStub.store.set(KEYS.TOKEN, 't');
  const calls = installFetch([{ status: 201, body: {} }, { status: 200, body: { id: 'a b' } }]);
  await api.createTransfer({ context_id: 'c', source_platform: 'claude', target_platform: 'chatgpt', status: 'success' });
  assert.deepEqual(calls[0].body, { context_id: 'c', source_platform: 'claude', target_platform: 'chatgpt', status: 'success' });
  await api.getContext('a b');
  assert.match(calls[1].url, /\/contexts\/a%20b$/);
  assert.throws(() => api.getContext(''), /context_id_required/);
});
