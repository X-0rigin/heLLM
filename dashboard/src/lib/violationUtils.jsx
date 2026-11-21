// Shared helpers and small components for violation lists outside the Violations page.

import { ACTION_COLORS, STATUS_COLORS, TYPE_BADGE_COLORS } from './colors'

// Used by LLMIcon and TypeBadge below.
const LLM_DOMAINS = {
  Claude:     'claude.ai',
  ChatGPT:    'chatgpt.com',
  Gemini:     'gemini.google.com',
  Copilot:    'copilot.microsoft.com',
  DeepSeek:   'chat.deepseek.com',
  Perplexity: 'perplexity.ai',
}

const TYPE_ICON = {
  keyword: '⌨',
  pii:     '🔒',
  file:    '📎',
  code:    '💻',
  regex:   '🔍',
}

// ── Helpers ────────────────────────────────────────────────────────────────────

export function getFriendlyKeyword(keyword) {
  if (!keyword) return 'Unknown'
  const map = {
    'password':    'Password',
    'confidential':'Confidential',
    'secret':      'Secret',
    'api key':     'API Key',
    'private key': 'Private Key',
    'drop table':  'DROP TABLE',
    'credit card': 'Credit Card',
    'file_upload': 'File Upload',
    'phone':       'Phone',
    'email':       'Email',
    'aadhaar':     'Aadhaar',
    'passport':    'Passport',
    'ssn':         'SSN',
    'bank account':'Bank Account',
  }
  const lower = keyword.toLowerCase()
  if (map[lower]) return map[lower]
  if (keyword.includes('\\d{3}-\\d{2}'))                          return 'SSN'
  if (keyword.includes('[2-9]{1}[0-9]{3}'))                       return 'Aadhaar'
  if (keyword.includes('\\d{4}') && keyword.includes('[- ]'))     return 'Credit Card'
  if (keyword.includes('\\d{4}[-') || keyword.includes('\\d{4}[- ]?\\d{4}')) return 'Credit Card'
  if (keyword.includes('[6-9]\\d{9}') || keyword.includes('\\+?91')) return 'Phone'
  if (keyword.includes('[A-Za-z0-9._%') || keyword.includes('@')) return 'Email'
  if (keyword.includes('[A-Z]{1,2}\\d{6'))                        return 'Passport'
  if (keyword.includes('\\d{8,17}'))                              return 'Bank Account'
  if (keyword.length > 20 && keyword.includes('\\'))              return 'Custom Pattern'
  return keyword
}

export function llmFromUrl(url = '') {
  if (url.includes('claude.ai'))             return 'Claude'
  if (url.includes('chatgpt.com'))           return 'ChatGPT'
  if (url.includes('gemini.google.com'))     return 'Gemini'
  if (url.includes('copilot.microsoft.com')) return 'Copilot'
  if (url.includes('deepseek.com'))          return 'DeepSeek'
  if (url.includes('perplexity.ai'))         return 'Perplexity'
  return null
}

export function relativeTime(dateStr) {
  const diff = Date.now() - new Date(dateStr).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1)  return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs  < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  return `${days}d ago`
}

export function formatFull(dateStr) {
  return new Date(dateStr).toLocaleString('en-GB', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
}

// ── Shared components ──────────────────────────────────────────────────────────

export function SeverityDot({ action, size = 8 }) {
  const color = ACTION_COLORS[action]?.color || ACTION_COLORS.default.color
  return (
    <span style={{
      display: 'inline-block', width: size, height: size,
      borderRadius: '50%', background: color, flexShrink: 0,
    }} />
  )
}

export function LLMIcon({ name }) {
  const domain = LLM_DOMAINS[name]
  if (!domain) return null
  return (
    <img
      src={name === 'Copilot' ? '/copilot.svg' : `https://www.google.com/s2/favicons?domain=${domain}&sz=16`}
      alt={name}
      width={14} height={14}
      style={{ borderRadius: 2, flexShrink: 0 }}
      onError={e => { e.currentTarget.style.display = 'none' }}
    />
  )
}

export function TypeBadge({ type }) {
  const s    = TYPE_BADGE_COLORS[type] || TYPE_BADGE_COLORS.keyword
  const icon = TYPE_ICON[type]         || TYPE_ICON.keyword
  return (
    <span
      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border tracking-wide"
      style={{ background: s.bg, color: s.color, borderColor: s.border }}>
      <span>{icon}</span>
      <span className="uppercase font-mono">{type || 'keyword'}</span>
    </span>
  )
}

export function StatusBadge({ status, onClick }) {
  const cfg = STATUS_COLORS[status] || STATUS_COLORS.open
  return (
    <button
      onClick={onClick ? e => { e.stopPropagation(); onClick() } : undefined}
      style={{
        padding: '2px 10px', borderRadius: 20, fontSize: 11, fontWeight: 500,
        color: cfg.color, background: cfg.bg, border: `1px solid ${cfg.border}`,
        cursor: onClick ? 'pointer' : 'default', whiteSpace: 'nowrap',
        transition: 'all 0.15s',
      }}>
      {cfg.label}
    </button>
  )
}
