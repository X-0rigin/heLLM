// Backend client for the transfer routes.
//
// Every request carries the stored token (device or password). On 401:
//   * device token → re-register once and retry (device tokens live one day)
//   * password token, or 401 login_required → end the session; the popup shows
//     the login screen
// On 403: identity failures (revoked device, inactive user, revoked membership)
// end the session; a route-level 403 such as `carry_disabled` or `forbidden`
// is a feature answer and only surfaces as an error.
// Errors surface as Error("backend_<status>: <detail>") with `.status`/`.code`.

import { getApiBase, getEnrolmentKey } from './managed.js';
import { ensureEnrolled } from './enrol.js';
import { ensureRegistered, getStoredAuth, endSession, RegisterError } from './device.js';

// 403 codes that mean "this token no longer identifies a servable user".
// Anything else on 403 is authorization or a feature gate, not a dead session.
export const IDENTITY_CODES = new Set([
  'token_missing', 'token_invalid', 'user_not_found', 'user_inactive',
  'membership_revoked', 'device_revoked', 'login_required', 'enrolment_revoked',
]);

export class BackendError extends Error {
  constructor(status, code, detail) {
    super(`backend_${status}: ${detail}`);
    this.name = 'BackendError';
    this.status = status;
    this.code = code ?? null;
  }
}

async function currentToken() {
  const auth = await getStoredAuth();
  if (auth?.token) return auth;
  if (await getEnrolmentKey()) {
    const r = await ensureEnrolled();
    const enrolled = await getStoredAuth();
    if (enrolled?.token) return enrolled;
    throw new BackendError(0, r.code ?? 'enrolment_pending', r.status);
  }
  const token = await ensureRegistered();
  return { token, authKind: 'device' };
}

async function parse(res) {
  const text = await res.text();
  if (!text) return null;
  try { return JSON.parse(text); } catch { return { error: text.slice(0, 200) }; }
}

export async function authedFetch(path, init = {}, { retry = true } = {}) {
  const auth = await currentToken();
  const res = await fetch(`${await getApiBase()}${path}`, {
    ...init,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${auth.token}` },
  });

  if (res.status === 401 || res.status === 403) {
    const body = await parse(res);
    const code = body?.code ?? null;
    // Enrolled tokens renew by enrolling again. A transient failure keeps the session.
    if (res.status === 401 && auth.authKind === 'enrolled' && retry) {
      const r = await ensureEnrolled({ force: true });
      if (r.status === 'enrolled') return authedFetch(path, init, { retry: false });
      throw new BackendError(res.status, r.code ?? code, body?.error || r.status);
    }
    const canRenew = res.status === 401 && auth.authKind === 'device' && code !== 'login_required' && retry;
    if (canRenew) {
      try {
        await ensureRegistered({ force: true });
        return authedFetch(path, init, { retry: false });
      } catch (err) {
        if (!(err instanceof RegisterError)) throw err;
        throw new BackendError(err.status, err.code, err.message);
      }
    }
    const identityFailure = res.status === 401 || code === null || IDENTITY_CODES.has(code);
    if (identityFailure) await endSession({ status: res.status, code, context: path });
    throw new BackendError(res.status, code, body?.error || `http_${res.status}`);
  }

  const body = await parse(res);
  if (!res.ok) {
    throw new BackendError(res.status, body?.code ?? null, body?.error || body?.message || `http_${res.status}`);
  }
  return body;
}

const postJson = (path, body) =>
  authedFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export function createContext({ source_platform, raw_content }) {
  return postJson('/contexts', { source_platform, raw_content });
}

export function getContext(contextId) {
  if (!contextId) throw new Error('context_id_required');
  return authedFetch(`/contexts/${encodeURIComponent(contextId)}`);
}

export function createTransfer({ context_id, source_platform, target_platform, status, error_message }) {
  const body = { context_id, source_platform, target_platform, status };
  if (error_message) body.error_message = error_message;
  return postJson('/transfers', body);
}
