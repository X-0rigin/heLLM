// Backend client for the transfer routes.
//
// Every request carries the stored token (device or password). On 401:
//   * device token → re-register once and retry (device tokens live one day)
//   * password token, or 401 login_required → end the session; the popup shows
//     the login screen
// On 403 (revoked device, inactive user, forbidden) → end the session, no retry.
// Errors surface as Error("backend_<status>: <detail>") with `.status`/`.code`.

import { API_BASE } from './config.js';
import { ensureRegistered, getStoredAuth, endSession, RegisterError } from './device.js';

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
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${auth.token}` },
  });

  if (res.status === 401 || res.status === 403) {
    const body = await parse(res);
    const code = body?.code ?? null;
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
    await endSession({ status: res.status, code, context: path });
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
