// Rule vocabulary shared by the Rules page and the rule dialog.

export const PII_PATTERNS = {
  'SSN':            String.raw`\b\d{3}-\d{2}-\d{4}\b`,
  'Credit Card':    String.raw`\b\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}\b`,
  'Email':          String.raw`\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z]{2,}\b`,
  'Phone':          String.raw`\b(\+?91[\s-]?)?[6-9]\d{9}\b|(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b`,
  'Passport':       String.raw`\b[A-Z]{1,2}\d{6,9}\b`,
  'Bank Account':   String.raw`\b\d{8,17}\b`,
  'Aadhaar Number': String.raw`\b[2-9]{1}[0-9]{3}\s?[0-9]{4}\s?[0-9]{4}\b`,
}
export const PII_SUBTYPES = [...Object.keys(PII_PATTERNS), 'Custom']
const PATTERN_LABELS = Object.fromEntries(Object.entries(PII_PATTERNS).map(([n, p]) => [p, n]))

export function detectPiiSubtype(keyword) {
  return PATTERN_LABELS[keyword] ?? 'Custom'
}

export const TYPE_LABEL = { keyword: 'Keyword', pii: 'PII', file: 'File upload', code: 'Code', regex: 'Regex' }

export const NOTIFY_LABEL = { none: 'None', admin: 'Admin', admin_manager: 'Admin + manager' }

export const SCOPE_LABEL = { org: 'Everyone', group: 'Group', user: 'User' }

const META = /[\\^$.|?*+()[\]{}]/

export function ruleName(r) {
  if (r.rule_type === 'file') return 'File upload'
  if (r.rule_type === 'pii') return (r.label && r.label !== 'Custom' ? r.label : PATTERN_LABELS[r.keyword]) || r.keyword
  return r.keyword
}

// One-line detail under the rule name.
export function ruleDetail(r) {
  const mode = r.match_mode === 'contains' ? 'Contains' : 'Exact word'
  if (r.rule_type === 'file') return 'Any file attached to a prompt'
  if (r.rule_type === 'keyword') return `${mode} · 1 keyword`
  if (r.rule_type === 'pii' && !META.test(r.keyword)) return `Custom PII · ${mode}`
  return r.keyword
}

export function scopeText(r) {
  if (!r.scope || r.scope === 'org') return 'Everyone'
  return r.scope_label || SCOPE_LABEL[r.scope]
}

export function formatCreated(ts) {
  return ts ? new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
}

export function isValidRegex(source) {
  try { new RegExp(source); return true } catch { return false }
}
