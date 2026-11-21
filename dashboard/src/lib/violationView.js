// Display helpers for the Violations page and drawer.

export const STATUS = {
  open:      { label: 'Open',      dot: 'var(--ds-warn-bar)' },
  resolved:  { label: 'Resolved',  dot: 'var(--ds-ok)' },
  dismissed: { label: 'Dismissed', dot: 'var(--ds-text-4)' },
}

// Soft highlight per action, for the matched text in snippets.
export const ACTION_TINT = {
  warn:       { bg: 'var(--ds-warn-bg)',   fg: 'var(--ds-warn-fg)' },
  redact:     { bg: 'var(--ds-redact-bg)', fg: 'var(--ds-redact-fg)' },
  hard_block: { bg: 'var(--ds-block-bg)',  fg: 'var(--ds-block-fg)' },
  silent_log: { bg: 'var(--ds-muted)',     fg: 'var(--ds-ink)' },
}

export const violationRef = (id) => `V-${String(id).padStart(4, '0')}`

export function initials(nameOrEmail) {
  const base = (nameOrEmail || '?').split('@')[0]
  const parts = base.split(/[\s._-]+/).filter(Boolean)
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : base.slice(0, 2)).toUpperCase()
}

export const displayUser = (v) => v.user_name || v.user_email || 'Unknown user'

// The text the user typed. Redactions keep it in original_snippet.
export const typedText = (v) => (v.action === 'redact' && v.original_snippet) || v.snippet || ''

const MASK = '█'
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Splits text into [{text, hit}] segments around what the rule matched. For a
// redaction the masked positions in the redacted text are exact; otherwise the
// rule's pattern (or keyword) is searched for, case-insensitively.
export function segments(text, v) {
  if (!text) return []
  if (v.action === 'redact' && v.redacted_snippet && v.redacted_snippet.length === text.length && v.redacted_snippet.includes(MASK)) {
    return runs(text, (i) => v.redacted_snippet[i] === MASK)
  }
  const source = v.rule_keyword || v.keyword
  if (!source || source === 'file_upload') return [{ text, hit: false }]
  const literal = v.rule_type === 'keyword' || v.rule_type === 'code' || !/[\\^$.|?*+()[\]{}]/.test(source)
  let re
  try { re = new RegExp(literal ? escapeRe(source) : source, 'gi') } catch { return [{ text, hit: false }] }
  const hits = new Array(text.length).fill(false)
  let m, guard = 0
  while ((m = re.exec(text)) && guard++ < 200) {
    if (m[0].length === 0) { re.lastIndex++; continue }
    for (let i = m.index; i < m.index + m[0].length; i++) hits[i] = true
  }
  return runs(text, (i) => hits[i])
}

function runs(text, isHit) {
  const out = []
  for (let i = 0; i < text.length; i++) {
    const hit = isHit(i)
    const last = out[out.length - 1]
    if (last && last.hit === hit) last.text += text[i]
    else out.push({ text: text[i], hit })
  }
  return out
}

// The redacted text as [{text}|{mask: length}] parts.
export function maskedParts(redacted) {
  return (redacted || '').split(/(█+)/).filter(Boolean)
    .map(p => (p[0] === MASK ? { mask: p.length } : { text: p }))
}

// Only http(s) URLs become links.
export function safeHref(url) {
  try { const u = new URL(url); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null } catch { return null }
}

export function fullTimestamp(ts) {
  const d = new Date(ts)
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString('en-GB', { hour12: false })}`
}

export const clockTime = (ts) => new Date(ts).toLocaleTimeString('en-GB', { hour12: false })

// "A, B and C"
export function listNames(names) {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}
