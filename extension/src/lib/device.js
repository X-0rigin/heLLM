// Device identity + session storage (docs/SCHEMA-MAPPING.md §3.2).
//
// On first run with no token the extension generates a UUID device_id, calls
// POST /api/devices/register and stores the 1-day device token. Every backend
// call then carries that token. An org user who signs in through the popup
// replaces it with a password token (and the login claims the device).
//
// The device_id is a bearer secret: never logged, never sent anywhere but
// /api/devices/register and the login claim.

import { getApiBase, getEnrolmentKey } from './managed.js';
import { KEYS, getLocal, setLocal, removeLocal } from './storage.js';

const TAG = '[heLLM][device]';

// One in-flight registration at a time, so install + startup + first sync
// racing on a cold start cannot POST three times.
let inFlightRegister = null;

function uuid() {
  return globalThis.crypto.randomUUID();
}

function extensionVersion() {
  try { return globalThis.chrome?.runtime?.getManifest?.().version ?? null; } catch { return null; }
}

export async function getOrCreateDeviceId() {
  const items = await getLocal([KEYS.DEVICE_ID]);
  if (items[KEYS.DEVICE_ID]) return items[KEYS.DEVICE_ID];
  const id = uuid();
  await setLocal({ [KEYS.DEVICE_ID]: id });
  return id;
}

// Sign-out and a refused claim both rotate the id: the old row keeps its
// attribution for audit, the browser becomes a brand-new anonymous device.
export async function rotateDeviceId() {
  const id = uuid();
  await setLocal({ [KEYS.DEVICE_ID]: id });
  await removeLocal([KEYS.DEVICE_BLOCKED]);
  return id;
}

export async function getStoredAuth() {
  const items = await getLocal([KEYS.TOKEN, KEYS.AUTH_KIND]);
  if (!items[KEYS.TOKEN]) return null;
  return { token: items[KEYS.TOKEN], authKind: items[KEYS.AUTH_KIND] ?? 'password' };
}

export async function storeSession({ token, authKind, user, org }) {
  const items = { [KEYS.TOKEN]: token, [KEYS.AUTH_KIND]: authKind };
  if (user?.email) items[KEYS.USER_EMAIL] = user.email;
  if (user?.name !== undefined) items[KEYS.USER_NAME] = user.name ?? null;
  if (org?.name !== undefined) items[KEYS.USER_ORG] = org.name ?? null;
  await setLocal(items);
  await removeLocal([KEYS.AUTH_ERROR]);
}

// Ends the current session. Keeps the device id (callers rotate it when the
// doc says so) and the user's email for the login prefill. Records why, so the
// popup can explain the logged-out state. The cached policy is NOT touched:
// enforcement stays on last-known-good (ground rule 7).
export async function endSession({ status, code, context } = {}) {
  await removeLocal([KEYS.TOKEN, KEYS.AUTH_KIND, KEYS.USER_NAME, KEYS.USER_ORG]);
  if (status) {
    await setLocal({ [KEYS.AUTH_ERROR]: { status, code: code ?? null, context: context ?? null, at: Date.now() } });
  }
}

export class RegisterError extends Error {
  constructor(status, code, message) {
    super(message || `register_failed_${status}`);
    this.name = 'RegisterError';
    this.status = status;
    this.code = code ?? null;
  }
}

// Returns a usable token, registering the device when there is none.
//   force: ignore any stored token and register again (401 retry path)
// Throws RegisterError on:
//   login_required  (401) this device is claimed by an org user: only the
//                         popup login can mint a token now
//   device_revoked / user_inactive (403) terminal until the id is rotated
//   provisioning_paused (503), rate_limited (429): transient
export async function ensureRegistered({ force = false } = {}) {
  // A managed browser enrols instead. It must never fall back to an anonymous
  // personal workspace, whose default policy would replace the org's.
  if (await getEnrolmentKey()) throw new RegisterError(0, 'managed_enrolment_pending', 'managed_enrolment_pending');
  if (!force) {
    const existing = await getStoredAuth();
    if (existing?.token) return existing.token;
    const { [KEYS.DEVICE_BLOCKED]: blocked } = await getLocal([KEYS.DEVICE_BLOCKED]);
    if (blocked) throw new RegisterError(403, blocked.code, 'device_blocked');
  }
  if (inFlightRegister) return inFlightRegister;

  inFlightRegister = (async () => {
    try {
      const deviceId = await getOrCreateDeviceId();
      // extension_version is optional server-side but must be a string when
      // present; omit it rather than send null.
      const payload = { device_id: deviceId };
      const version = extensionVersion();
      if (version) payload.extension_version = version;
      const res = await fetch(`${await getApiBase()}/devices/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      let body = null;
      try { body = await res.json(); } catch { body = null; }

      if (res.ok && body?.token) {
        await removeLocal([KEYS.DEVICE_BLOCKED]);
        await storeSession({ token: body.token, authKind: 'device', user: body.user, org: body.org });
        console.log(`${TAG} registered (created=${body.created})`);
        return body.token;
      }

      const code = body?.code ?? null;
      if (res.status === 401 && code === 'login_required') {
        await endSession({ status: 401, code, context: 'register' });
      } else if (res.status === 403) {
        await endSession({ status: 403, code, context: 'register' });
        await setLocal({ [KEYS.DEVICE_BLOCKED]: { code, at: Date.now() } });
      }
      throw new RegisterError(res.status, code, body?.error);
    } finally {
      inFlightRegister = null;
    }
  })();
  return inFlightRegister;
}
