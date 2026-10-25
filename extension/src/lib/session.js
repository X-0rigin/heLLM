// Popup-side session transitions (docs/SCHEMA-MAPPING.md §3.2 flows 2 and 4),
// kept free of DOM so they can be tested.
//
// Login (the claim): the request carries this install's device_id and, as
// proof of possession, the current token in the Authorization header. The
// backend re-points the device to the org user and answers with a password
// token that carries `did`. If the device already belongs to a different org
// user it is not re-pointed and `rotate_device_id` tells us to become a fresh
// anonymous device.
//
// Sign-out: clear the session AND rotate the device_id, so the browser is a
// brand-new anonymous device on the next registration; the old row keeps its
// attribution for audit.

import { getOrCreateDeviceId, getStoredAuth, storeSession, endSession, rotateDeviceId } from './device.js';
import { KEYS, removeLocal } from './storage.js';

export async function buildLoginRequest({ email, password }) {
  const deviceId = await getOrCreateDeviceId();
  const auth = await getStoredAuth();
  const headers = { 'Content-Type': 'application/json' };
  if (auth?.token) headers.Authorization = `Bearer ${auth.token}`;
  return {
    headers,
    body: { email, password, source: 'extension', device_id: deviceId },
  };
}

// `data` is the login response body. Returns { claimed, rotated }.
export async function applyLoginResponse(data, { email } = {}) {
  await storeSession({ token: data.token, authKind: 'password', user: email ? { email } : undefined });
  const claimed = !!data.device?.claimed;
  let rotated = false;
  if (data.device && data.device.rotate_device_id) {
    await rotateDeviceId();
    rotated = true;
  }
  return { claimed, rotated };
}

export async function signOut() {
  await endSession();
  await removeLocal([KEYS.USER_EMAIL, KEYS.AUTH_ERROR]);
  await rotateDeviceId();
}
