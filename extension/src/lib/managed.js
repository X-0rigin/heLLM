// Policy pushed by Google Admin / Intune (chrome.storage.managed, schema.json).
// Read-only for the extension. Unavailable or empty means an unmanaged browser.
import { API_BASE } from './config.js';

export async function getManagedConfig() {
  try {
    const area = globalThis.chrome?.storage?.managed;
    if (!area) return {};
    return (await area.get(['enrolment_key', 'api_base'])) ?? {};
  } catch {
    return {};
  }
}

export async function getEnrolmentKey() {
  const { enrolment_key: key } = await getManagedConfig();
  return typeof key === 'string' && key.trim() ? key.trim() : null;
}

// https only (http just for localhost): every token goes to this address.
export function validApiBase(value) {
  if (typeof value !== 'string') return null;
  try {
    const u = new URL(value);
    const local = u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname);
    if (u.protocol !== 'https:' && !local) return null;
    return value.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export async function getApiBase() {
  const { api_base: base } = await getManagedConfig();
  return validApiBase(base) ?? API_BASE;
}
