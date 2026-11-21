// Vocabulary shared by the LLM control page and the platform dialog.

export const ACCESS = [
  { value: 'allowed', label: 'Allowed', dot: 'var(--ds-ok)',        hint: 'Open to use, rules still apply', meaning: 'Open to use, rules still apply' },
  { value: 'warn',    label: 'Warn',    dot: 'var(--ds-warn-bar)',  hint: 'Notice shown on every visit',    meaning: 'User sees a notice on every visit' },
  { value: 'blocked', label: 'Block',   dot: 'var(--ds-block-bar)', hint: 'Page is blocked in the browser', meaning: 'Page is blocked in the browser' },
]

// Sites the extension can run on: its manifest's content_scripts matches
// (extension/src/manifest.json). Keep in step when that list changes. A
// platform outside it is saved but not enforced in the browser.
export const EXTENSION_HOSTS = [
  'claude.ai', 'chatgpt.com', 'gemini.google.com',
  'copilot.microsoft.com', 'chat.deepseek.com', 'perplexity.ai',
]

export function isCovered(domain) {
  const d = (domain || '').toLowerCase()
  return !!d && EXTENSION_HOSTS.some(h => h === d || h.endsWith(`.${d}`))
}

// Mirrors the API: "https://www.Chat.Mistral.ai/app" → "chat.mistral.ai".
export function cleanDomain(raw) {
  let s = (raw || '').trim().toLowerCase()
  if (!s) return ''
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(s)) s = `https://${s}`
  try { return new URL(s).hostname.replace(/^www\./, '').replace(/\.$/, '') } catch { return '' }
}

export const isHostname = (d) => /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(d)

export function LetterTile({ name, size = 36 }) {
  return (
    <span aria-hidden="true" style={{ width: size, height: size, borderRadius: 9, background: 'var(--ds-ink)', color: '#FFFFFF', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 600, flex: 'none' }}>
      {(name || '?').trim().charAt(0).toUpperCase() || '?'}
    </span>
  )
}
