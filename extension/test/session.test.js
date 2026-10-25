import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installChrome } from './helpers/chrome-stub.js';

let chromeStub;
beforeEach(() => { chromeStub = installChrome(); });

const { KEYS } = await import('../src/lib/storage.js');
const session = await import('../src/lib/session.js');

test('login request carries the device id and the current token as proof of possession', async () => {
  chromeStub.store.set(KEYS.DEVICE_ID, '11111111-2222-4333-8444-555555555555');
  chromeStub.store.set(KEYS.TOKEN, 'device-tok');
  chromeStub.store.set(KEYS.AUTH_KIND, 'device');
  const req = await session.buildLoginRequest({ email: 'a@b.test', password: 'pw' });
  assert.deepEqual(req.body, { email: 'a@b.test', password: 'pw', source: 'extension', device_id: '11111111-2222-4333-8444-555555555555' });
  assert.equal(req.headers.Authorization, 'Bearer device-tok');
});

test('login request without a stored token sends no Authorization header but still a (fresh) device id', async () => {
  const req = await session.buildLoginRequest({ email: 'a@b.test', password: 'pw' });
  assert.equal(req.headers.Authorization, undefined);
  assert.match(req.body.device_id, /^[0-9a-f-]{36}$/);
  assert.equal(chromeStub.store.get(KEYS.DEVICE_ID), req.body.device_id);
});

test('a claimed login replaces the device token with the password token and keeps the device id', async () => {
  chromeStub.store.set(KEYS.DEVICE_ID, 'dev-1');
  chromeStub.store.set(KEYS.TOKEN, 'device-tok');
  chromeStub.store.set(KEYS.AUTH_KIND, 'device');
  chromeStub.store.set(KEYS.AUTH_ERROR, { status: 401 });
  const r = await session.applyLoginResponse({ token: 'pw-tok', device: { claimed: true, rotate_device_id: false } }, { email: 'a@b.test' });
  assert.deepEqual(r, { claimed: true, rotated: false });
  assert.equal(chromeStub.store.get(KEYS.TOKEN), 'pw-tok');
  assert.equal(chromeStub.store.get(KEYS.AUTH_KIND), 'password');
  assert.equal(chromeStub.store.get(KEYS.DEVICE_ID), 'dev-1');
  assert.equal(chromeStub.store.has(KEYS.AUTH_ERROR), false);
});

test('a refused claim (device held by another org user) rotates the device id', async () => {
  chromeStub.store.set(KEYS.DEVICE_ID, 'dev-1');
  const r = await session.applyLoginResponse({ token: 'pw-tok', device: { claimed: false, rotate_device_id: true } });
  assert.deepEqual(r, { claimed: false, rotated: true });
  assert.notEqual(chromeStub.store.get(KEYS.DEVICE_ID), 'dev-1');
  assert.equal(chromeStub.store.get(KEYS.TOKEN), 'pw-tok');
});

test('sign-out clears the session and rotates the device id', async () => {
  chromeStub.store.set(KEYS.DEVICE_ID, 'dev-1');
  chromeStub.store.set(KEYS.TOKEN, 'pw-tok');
  chromeStub.store.set(KEYS.AUTH_KIND, 'password');
  chromeStub.store.set(KEYS.USER_EMAIL, 'a@b.test');
  chromeStub.store.set(KEYS.RULES, [{ keyword: 'x' }]);
  await session.signOut();
  for (const k of [KEYS.TOKEN, KEYS.AUTH_KIND, KEYS.USER_EMAIL, KEYS.USER_NAME, KEYS.USER_ORG]) assert.equal(chromeStub.store.has(k), false, k);
  assert.notEqual(chromeStub.store.get(KEYS.DEVICE_ID), 'dev-1');
  assert.deepEqual(chromeStub.store.get(KEYS.RULES), [{ keyword: 'x' }], 'last-known-good policy is kept');
});
