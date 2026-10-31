// Managed enrolment (docs/SCHEMA-MAPPING.md §3.5).
//
// With an enrolment_key in managed storage and no password or enrolled session,
// read the profile email and call POST /api/auth/enrol. Network failures, 429 and
// 5xx back off; a 403 stops until the next startup or policy change.
//
// ensureEnrolled resolves { status }:
//   no_key    not a managed enrolment; existing behaviour applies
//   skipped   a password or enrolled session already exists
//   enrolled  a token was stored
//   retry     transient failure, { delayMinutes } until the next attempt
//   backoff   still waiting from an earlier failure
//   stopped   refused, { code }

import { getApiBase, getEnrolmentKey } from './managed.js';
import { getOrCreateDeviceId, rotateDeviceId, getStoredAuth, storeSession, endSession } from './device.js';
import { KEYS, getLocal, setLocal, removeLocal } from './storage.js';

const MAX_DELAY_MINUTES = 60;

export function backoffMinutes(attempts) {
  return Math.min(MAX_DELAY_MINUTES, 2 ** attempts);
}

async function profileEmail() {
  try {
    const info = await globalThis.chrome.identity.getProfileUserInfo({ accountStatus: 'ANY' });
    return info?.email || null;
  } catch {
    return null;
  }
}

async function scheduleRetry() {
  const { [KEYS.ENROL_STATE]: state } = await getLocal([KEYS.ENROL_STATE]);
  const attempts = state?.attempts ?? 0;
  const delayMinutes = backoffMinutes(attempts);
  await setLocal({ [KEYS.ENROL_STATE]: { attempts: attempts + 1, next_at: Date.now() + delayMinutes * 60_000 } });
  return { status: 'retry', delayMinutes };
}

async function stop(code, auth) {
  await setLocal({ [KEYS.ENROL_STATE]: { blocked_code: code } });
  // A device token stays usable; a dead enrolled session must not linger.
  if (auth?.authKind === 'enrolled') await endSession({ status: 403, code, context: 'enrol' });
  return { status: 'stopped', code };
}

async function attempt({ key, email, auth }) {
  let token = auth?.token ?? null;
  for (let rotated = false; ; rotated = true) {
    const base = await getApiBase();
    const deviceId = await getOrCreateDeviceId();
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    let res;
    try {
      res = await fetch(`${base}/auth/enrol`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ enrolment_key: key, email, device_id: deviceId }),
      });
    } catch {
      return scheduleRetry();
    }
    let body = null;
    try { body = await res.json(); } catch { body = null; }

    if (res.ok && body?.token) {
      await storeSession({ token: body.token, authKind: 'enrolled', user: body.user, org: body.org });
      await removeLocal([KEYS.ENROL_STATE]);
      if (body.device?.rotate_device_id) await rotateDeviceId();
      return { status: 'enrolled' };
    }

    // This browser cannot prove it holds its anonymous device (token lost): become
    // a fresh device and retry once. The old row ages out via the cleanup job.
    const code = body?.code ?? null;
    if (!rotated && (code === 'device_token_required' || code === 'device_not_held')) {
      await rotateDeviceId();
      token = null;
      continue;
    }
    if (res.status === 429 || res.status >= 500) return scheduleRetry();
    return stop(code ?? `http_${res.status}`, auth);
  }
}

let inFlight = null;

// reset: forget earlier refusals and backoff (startup, policy change).
// force: enrol even with an enrolled session (renewal) and ignore backoff.
export async function ensureEnrolled({ force = false, reset = false } = {}) {
  const key = await getEnrolmentKey();
  if (!key) return { status: 'no_key' };
  if (reset) await removeLocal([KEYS.ENROL_STATE]);

  const auth = await getStoredAuth();
  if (!force && (auth?.authKind === 'password' || auth?.authKind === 'enrolled')) return { status: 'skipped' };

  if (!force) {
    const { [KEYS.ENROL_STATE]: state } = await getLocal([KEYS.ENROL_STATE]);
    if (state?.blocked_code) return { status: 'stopped', code: state.blocked_code };
    if (state?.next_at > Date.now()) return { status: 'backoff' };
  }
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      const email = await profileEmail();
      if (!email) return stop('no_profile_email', auth);
      return await attempt({ key, email, auth });
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}
