// Where the console session token lives. "Keep me signed in" uses
// localStorage (survives closing the browser); otherwise sessionStorage
// (ends with the browser session). Reads check both.
const KEY = 'hellm_token'

function safe(fn, fallback = null) {
  try { return fn() } catch { return fallback }
}

export function getToken() {
  return safe(() => sessionStorage.getItem(KEY)) || safe(() => localStorage.getItem(KEY))
}

export function setToken(token, { persist }) {
  clearToken()
  safe(() => (persist ? localStorage : sessionStorage).setItem(KEY, token))
}

export function clearToken() {
  safe(() => sessionStorage.removeItem(KEY))
  safe(() => localStorage.removeItem(KEY))
}
