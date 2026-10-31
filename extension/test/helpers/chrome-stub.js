// Minimal chrome.* stub for node:test. Only what lib/ touches: storage.local
// (promise API, in-memory), runtime.getManifest. Each test file installs a
// fresh one with installChrome() and can read/seed the store directly.

export function installChrome({ version = '2.3.0', managed = null, email = 'emp@corp.test' } = {}) {
  const store = new Map();
  const local = {
    async get(keys) {
      const list = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys ?? {});
      const out = {};
      for (const k of list) if (store.has(k)) out[k] = store.get(k);
      if (keys && typeof keys === 'object' && !Array.isArray(keys)) {
        for (const [k, v] of Object.entries(keys)) if (!(k in out)) out[k] = v;
      }
      return out;
    },
    async set(items) { for (const [k, v] of Object.entries(items)) store.set(k, v); },
    async remove(keys) { for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k); },
  };
  globalThis.chrome = {
    storage: {
      local,
      ...(managed ? { managed: { get: async () => managed } } : {}),
    },
    identity: { getProfileUserInfo: async () => ({ email }) },
    runtime: { getManifest: () => ({ version }) },
  };
  return { store, local };
}

// fetch stub: queue of responders; each call pops the next. A responder is
// {status, body} or a function (url, init) → {status, body}.
export function installFetch(responders) {
  const calls = [];
  const queue = [...responders];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init, body: init?.body ? JSON.parse(init.body) : null, headers: init?.headers ?? {} });
    const next = queue.shift();
    if (!next) throw new Error(`unexpected fetch: ${url}`);
    const r = typeof next === 'function' ? next(url, init) : next;
    const text = r.body === undefined ? '' : JSON.stringify(r.body);
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      headers: new Map(Object.entries(r.headers ?? {})),
      async json() { return JSON.parse(text); },
      async text() { return text; },
    };
  };
  return calls;
}
