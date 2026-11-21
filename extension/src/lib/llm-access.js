// Which configured AI platform a page belongs to, and what access it has.
// A platform's domain matches that exact host and its subdomains; a domain that
// merely appears elsewhere in the URL (a path, a query string) does not.

export function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/\.$/, ''); } catch { return null; }
}

export function matchLlm(url, llms) {
  const host = hostOf(url);
  if (!host || !Array.isArray(llms)) return null;
  let best = null;
  for (const llm of llms) {
    const domain = String(llm?.domain || '').toLowerCase().replace(/^\.+|\.+$/g, '');
    if (!domain) continue;
    if (host === domain || host.endsWith(`.${domain}`)) {
      if (!best || domain.length > best.domain.length) best = { llm, domain };
    }
  }
  return best ? best.llm : null;
}

// A redirect target is followed only if it is an http(s) URL, so a stored
// value can never run script on the AI site.
export function safeRedirect(url) {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch { return null; }
}

// 'block' | 'warn' | 'allow' for a matched platform (or none).
export function accessFor(llm) {
  if (llm?.status === 'blocked') return 'block';
  if (llm?.status === 'warn') return 'warn';
  return 'allow';
}
