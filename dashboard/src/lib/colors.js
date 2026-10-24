// ── Single source of truth for semantic color maps ────────────────────────────
// All action/status/type/LLM color decisions live here.
// Components import from this file — never define color maps inline.

export const ACTION_COLORS = {
  hard_block: { color: '#ef4444', label: 'Critical Violation' },
  warn:       { color: '#f59e0b', label: 'Policy Warning'     },
  silent_log: { color: '#3b82f6', label: 'Logged Activity'    },
  redact:     { color: '#0d9488', label: 'Redacted'           },
  default:    { color: '#94a3b8', label: 'Violation'          },
}

export const STATUS_COLORS = {
  open:      { label: 'Open',      color: '#f59e0b', bg: 'rgba(245,158,11,0.1)',  border: 'rgba(245,158,11,0.25)'  },
  resolved:  { label: 'Resolved',  color: '#10b981', bg: 'rgba(16,185,129,0.1)',  border: 'rgba(16,185,129,0.25)'  },
  dismissed: { label: 'Dismissed', color: '#64748b', bg: 'rgba(100,116,139,0.1)', border: 'rgba(100,116,139,0.25)' },
}

export const BADGE_COLORS = {
  hard_block: { bg: '#fef2f2', color: '#991b1b', border: '#fecaca' },
  warn:       { bg: '#fffbeb', color: '#92400e', border: '#fde68a' },
  silent_log: { bg: '#eff6ff', color: '#1e40af', border: '#bfdbfe' },
  redact:     { bg: '#f0fdfa', color: '#134e4a', border: '#99f6e4' },
  allowed:    { bg: '#f0fdf4', color: '#166534', border: '#bbf7d0' },
  blocked:    { bg: '#fef2f2', color: '#991b1b', border: '#fecaca' },
  default:    { bg: '#f3f4f6', color: '#374151', border: '#e5e7eb' },
}

export const BADGE_LABELS = {
  hard_block: 'Blocked',
  warn:       'Warn',
  silent_log: 'Log',
  redact:     'Redact',
  allowed:    'Allowed',
  blocked:    'Blocked',
}

export const TYPE_BADGE_COLORS = {
  keyword: { bg: '#f3f4f6', color: '#374151', border: '#e5e7eb' },
  pii:     { bg: '#faf5ff', color: '#6b21a8', border: '#e9d5ff' },
  file:    { bg: '#eff6ff', color: '#1e40af', border: '#bfdbfe' },
  code:    { bg: '#fff7ed', color: '#9a3412', border: '#fed7aa' },
  regex:   { bg: '#f0fdfa', color: '#134e4a', border: '#99f6e4' },
}

export const LLM_COLORS = {
  Claude:     '#d97706',
  ChatGPT:    '#16a34a',
  Gemini:     '#2563eb',
  Copilot:    '#7c3aed',
  DeepSeek:   '#0f766e',
  Perplexity: '#dc2626',
  Unknown:    '#9ca3af',
}

// Stat card colors used on the Violations summary bar
export const STAT_COLORS = {
  critical: '#dc2626',
  warnings: '#d97706',
  logged:   '#2563eb',
}
