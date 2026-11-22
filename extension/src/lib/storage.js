// chrome.storage.local keys and promise helpers. One place for every key so
// background, popup and content agree on names.
//
// Never chrome.storage.sync for identity: the device id must not follow the
// user across browsers.

export const KEYS = {
  TOKEN:          'hellm_token',
  AUTH_KIND:      'hellm_auth_kind',      // 'device' | 'password' | 'enrolled'
  ENROL_STATE:    'hellm_enrol_state',    // { attempts, next_at } or { blocked_code }
  DEVICE_ID:      'hellm_device_id',      // UUID v4, client-generated, a bearer secret
  DEVICE_BLOCKED: 'hellm_device_blocked', // { code, at } after a terminal 403 from register
  AUTH_ERROR:     'hellm_auth_error',     // { status, code, context, at } for the popup
  USER_EMAIL:     'hellm_user_email',
  USER_NAME:      'hellm_user_name',
  USER_ORG:       'hellm_user_org',
  RULES:          'hellm_rules',
  LLMS:           'hellm_llms',
  CARRY:          'hellm_carry',          // { enabled, source } from GET /api/policy
  LAST_SYNC:      'hellm_last_sync',
  ACTIVITY:       'hellm_activity',       // { day, today, last } see lib/activity.js
};

function area() {
  return globalThis.chrome?.storage?.local;
}

export async function getLocal(keys) {
  return area().get(keys);
}

export async function setLocal(items) {
  return area().set(items);
}

export async function removeLocal(keys) {
  return area().remove(keys);
}
