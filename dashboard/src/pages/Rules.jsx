import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { Plus, Trash2, Pencil, Search, ChevronDown, Lock, Info, Copy, Check } from 'lucide-react'
import api from '../lib/api'
import Badge from '../components/Badge'
import Modal from '../components/Modal'
import { SortIcon, ColFilter } from '../components/TableUtils'

// ── Constants ─────────────────────────────────────────────────────────────────

const RULE_TYPES = [
  { value: 'keyword', label: 'Keyword' },
  { value: 'pii',     label: 'PII' },
  { value: 'file',    label: 'File Upload' },
  { value: 'code',    label: 'Code' },
  { value: 'regex',   label: 'Regex' },
]

const PII_SUBTYPES = ['SSN', 'Credit Card', 'Email', 'Phone', 'Passport', 'Bank Account', 'Aadhaar Number', 'Custom']

const PII_PATTERNS = {
  'SSN':            String.raw`\b\d{3}-\d{2}-\d{4}\b`,
  'Credit Card':    String.raw`\b\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}\b`,
  'Email':          String.raw`\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z]{2,}\b`,
  'Phone':          String.raw`\b(\+?91[\s-]?)?[6-9]\d{9}\b|(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b`,
  'Passport':       String.raw`\b[A-Z]{1,2}\d{6,9}\b`,
  'Bank Account':   String.raw`\b\d{8,17}\b`,
  'Aadhaar Number': String.raw`\b[2-9]{1}[0-9]{3}\s?[0-9]{4}\s?[0-9]{4}\b`,
}

const CODE_LANGUAGES = ['Any', 'Python', 'JavaScript', 'SQL', 'Bash', 'Java', 'C++', 'Other']

function getCodePlaceholder(lang) {
  const map = {
    SQL: 'e.g. DROP TABLE, exec(',
    Python: 'e.g. import os, subprocess',
    JavaScript: 'e.g. eval(, require("',
    Bash: 'e.g. rm -rf, curl |',
    Java: 'e.g. Runtime.exec(',
    'C++': 'e.g. system(',
  }
  return map[lang] || 'e.g. code pattern'
}

const SCOPE_SEGMENTS = [
  { value: 'org',   label: 'Everyone', color: '#6b7280', bg: 'rgba(107,114,128,0.15)', border: 'rgba(107,114,128,0.3)' },
  { value: 'group', label: 'Group',    color: '#2563eb', bg: 'rgba(37,99,235,0.15)',   border: 'rgba(37,99,235,0.3)'   },
  { value: 'user',  label: 'User',     color: '#16a34a', bg: 'rgba(22,163,74,0.15)',   border: 'rgba(22,163,74,0.3)'   },
]

const ACTION_SEGMENTS = [
  { value: 'hard_block', label: 'Hard Block', color: '#ef4444', bg: 'rgba(239,68,68,0.18)',  border: 'rgba(239,68,68,0.35)'  },
  { value: 'warn',       label: 'Warn',       color: '#f59e0b', bg: 'rgba(245,158,11,0.18)', border: 'rgba(245,158,11,0.35)' },
  { value: 'silent_log', label: 'Silent Log', color: '#22d3ee', bg: 'rgba(34,211,238,0.18)', border: 'rgba(34,211,238,0.35)' },
  { value: 'redact',     label: 'Redact',     color: '#0d9488', bg: 'rgba(13,148,136,0.18)',  border: 'rgba(13,148,136,0.35)'  },
]

const NOTIFY_SEGMENTS = [
  { value: 'none',          label: 'None',            color: 'var(--t3)', bg: 'rgba(100,116,139,0.15)', border: 'rgba(100,116,139,0.3)' },
  { value: 'admin',         label: 'Admin',           color: 'var(--t1)', bg: 'rgba(100,116,139,0.15)', border: 'rgba(100,116,139,0.3)' },
  { value: 'admin_manager', label: 'Admin + Manager', color: 'var(--t1)', bg: 'rgba(100,116,139,0.15)', border: 'rgba(100,116,139,0.3)' },
]

const TYPE_LABELS = { keyword: 'Keyword', pii: 'PII', file: 'File', code: 'Code', regex: 'Regex' }

const TYPE_BADGE_STYLES = {
  keyword: { bg: '#f1f5f9', color: '#64748b', border: '#e2e8f0' },
  pii:     { bg: '#f3e8ff', color: '#7c3aed', border: '#e9d5ff' },
  file:    { bg: '#dbeafe', color: '#1d4ed8', border: '#bfdbfe' },
  code:    { bg: '#fff7ed', color: '#c2410c', border: '#fed7aa' },
  regex:   { bg: '#ccfbf1', color: '#0f766e', border: '#99f6e4' },
}

function detectPiiSubtype(keyword) {
  const match = Object.entries(PII_PATTERNS).find(([, p]) => p === keyword)
  return match ? match[0] : 'Custom'
}

// Reverse map: pattern string → friendly label (for auto-detection on existing rules)
const PATTERN_LABELS = Object.fromEntries(
  Object.entries(PII_PATTERNS).map(([name, pattern]) => [pattern, name])
)

function resolveKeywordDisplay(rule) {
  const label = rule.label || PATTERN_LABELS[rule.keyword] || null
  return { label, pattern: rule.keyword }
}

// ── Shared Sub-components ─────────────────────────────────────────────────────

function PillToggle({ segments, value, saving, onChange }) {
  const idx    = segments.findIndex(s => s.value === value)
  const active = segments[Math.max(0, idx)]
  const n      = segments.length
  return (
    <div className="pill-toggle">
      <div aria-hidden="true" style={{
        position: 'absolute', top: '3px', bottom: '3px', left: '3px',
        width: `calc((100% - 6px) / ${n})`, borderRadius: '9999px',
        background: active.bg, border: `1px solid ${active.border}`,
        transform: `translateX(calc(100% * ${Math.max(0, idx)}))`,
        transition: 'transform 0.2s ease, background 0.2s ease, border-color 0.2s ease',
        pointerEvents: 'none',
      }} />
      {segments.map(seg => {
        const isActive = value === seg.value
        return (
          <button key={seg.value} type="button" disabled={saving}
            onClick={() => !isActive && onChange(seg.value)}
            className="pill-toggle-btn"
            style={{ color: isActive ? seg.color : 'var(--t4)', fontWeight: isActive ? 600 : 400 }}>
            {seg.label}
          </button>
        )
      })}
    </div>
  )
}

function TagInput({ tags, setTags, existingKeywords = [], placeholder, itemLabel = 'keyword', itemVerb = 'added' }) {
  const [input,   setInput]   = useState('')
  const inputRef = useRef(null)

  function addRaw(raw) {
    raw.split(',').map(s => s.trim()).filter(Boolean).forEach(val => {
      setTags(prev => prev.includes(val) ? prev : [...prev, val])
    })
  }

  function handleKeyDown(e) {
    if ((e.key === 'Enter' || e.key === ',') && input.trim()) {
      e.preventDefault(); addRaw(input); setInput('')
    } else if (e.key === 'Backspace' && !input && tags.length) {
      setTags(prev => prev.slice(0, -1))
    }
  }

  function handleChange(e) {
    const val = e.target.value
    if (val.endsWith(',')) { addRaw(val.slice(0, -1)); setInput('') }
    else setInput(val)
  }

  function handlePaste(e) {
    e.preventDefault()
    addRaw(e.clipboardData.getData('text'))
    setInput('')
  }

  return (
    <div>
      <div className="tag-input" onClick={() => inputRef.current?.focus()}>
        {tags.map(tag => {
          const isDupe = existingKeywords.includes(tag.toLowerCase())
          return (
            <span key={tag} className="tag-pill">
              {isDupe && <span className="tag-pill-warn" title="Rule already exists">⚠</span>}
              {tag}
              <button type="button" className="tag-pill-remove"
                onClick={e => { e.stopPropagation(); setTags(prev => prev.filter(t => t !== tag)) }}>
                ×
              </button>
            </span>
          )
        })}
        <input
          ref={inputRef}
          value={input}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          className="tag-input-field"
          placeholder={tags.length === 0 ? placeholder : ''}
        />
      </div>
      <p className="tag-input-hint">
        Press <kbd className="tag-input-kbd">Enter ↵</kbd> or <kbd className="tag-input-kbd">,</kbd> to add a {itemLabel}
        {tags.length > 0 && (
          <span className="tag-input-hint-count">
            · {tags.length} {itemLabel}{tags.length !== 1 ? 's' : ''} will be {itemVerb}
          </span>
        )}
      </p>
    </div>
  )
}

function CustomSelect({ value, onChange, options, placeholder = 'Select…' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    function onDown(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen(v => !v)}
        className="field-input w-full flex items-center justify-between text-left">
        <span className={value ? 'custom-select-value-set' : 'custom-select-value-empty'}>{value || placeholder}</span>
        <ChevronDown size={14} className={`custom-select-chevron${open ? ' custom-select-chevron-open' : ''}`} />
      </button>
      {open && (
        <div className="custom-select-dropdown">
          {options.map(opt => (
            <button key={opt} type="button" onClick={() => { onChange(opt); setOpen(false) }}
              className="custom-select-option"
              style={{ background: value === opt ? 'var(--accent-muted)' : 'transparent', color: value === opt ? 'var(--accent)' : 'var(--t2)' }}
              onMouseEnter={e => { if (value !== opt) e.currentTarget.style.background = 'var(--bg-hover)' }}
              onMouseLeave={e => { if (value !== opt) e.currentTarget.style.background = 'transparent' }}>
              {opt}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function RegexInput({ value, onChange, placeholder = String.raw`e.g. \b\d{3}-\d{2}-\d{4}\b` }) {
  const [showTest, setShowTest] = useState(false)
  const [testStr,  setTestStr]  = useState('')

  const open = showTest && value.trim().length > 0

  const testResult = (() => {
    if (!testStr || !value.trim()) return null
    try { return new RegExp(value).test(testStr) ? 'match' : 'no-match' }
    catch { return 'invalid' }
  })()

  function handleChange(e) {
    onChange(e.target.value)
    if (!e.target.value.trim()) { setShowTest(false); setTestStr('') }
  }

  return (
    <div>
      <div className="flex gap-2">
        <input value={value} onChange={handleChange}
          className="field-input flex-1 text-xs regex-input-field"
          placeholder={placeholder}
        />
        <button type="button"
          onClick={() => setShowTest(v => !v)}
          className="regex-test-btn"
          style={{ color: open ? 'var(--accent)' : 'var(--t3)' }}>
          {open ? 'Hide Test' : 'Test Pattern'}
        </button>
      </div>
      <div className="regex-test-panel" style={{
        maxHeight: open ? '160px' : '0px',
        opacity:   open ? 1 : 0,
        marginTop: open ? '8px' : '0',
      }}>
        <div className="space-y-1.5">
          <input value={testStr} onChange={e => setTestStr(e.target.value)}
            className="field-input text-xs"
            placeholder="Enter a test string…"
          />
          {testStr && testResult && (
            <p className="text-[11px]" style={{
              color: testResult === 'match' ? '#84cc16' : testResult === 'no-match' ? '#ef4444' : '#f59e0b'
            }}>
              {testResult === 'match' ? '✅ Match found' : testResult === 'no-match' ? '❌ No match' : '⚠️ Invalid regex'}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Scope target selector ─────────────────────────────────────────────────────

function ScopeSelect({ value, onChange, options, placeholder, loading }) {
  const [search, setSearch] = useState('')
  const [open,   setOpen]   = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    function handler(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const filtered = options.filter(o => {
    const q = search.toLowerCase()
    return !q || (o.name || '').toLowerCase().includes(q) || (o.email || '').toLowerCase().includes(q)
  })

  const selected = options.find(o => o.id === value)

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button"
        onClick={() => { setOpen(v => !v); setSearch('') }}
        className="field-input w-full flex items-center justify-between text-left"
        style={{ color: selected ? 'var(--t1)' : 'var(--t4)' }}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {loading ? 'Loading…' : selected ? (selected.name || selected.email) : placeholder}
        </span>
        <ChevronDown size={14} style={{ flexShrink: 0, opacity: 0.5 }} />
      </button>

      {open && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 500,
          background: 'var(--bg-card)', border: '1px solid var(--border-input)',
          borderRadius: 8, boxShadow: '0 4px 16px rgba(0,0,0,0.1)', overflow: 'hidden',
        }}>
          <div style={{ padding: '6px 8px', borderBottom: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Search size={12} style={{ color: 'var(--t4)', flexShrink: 0 }} />
              <input
                autoFocus
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search…"
                style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', fontSize: 12, color: 'var(--t1)' }}
              />
            </div>
          </div>
          <div style={{ maxHeight: 200, overflowY: 'auto' }}>
            {filtered.length === 0 ? (
              <p style={{ padding: '10px 12px', fontSize: 12, color: 'var(--t4)', textAlign: 'center' }}>No results</p>
            ) : filtered.map(o => (
              <button key={o.id} type="button"
                onClick={() => { onChange(o.id); setOpen(false) }}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', gap: 8,
                  padding: '8px 12px', background: o.id === value ? 'var(--accent-muted)' : 'transparent',
                  border: 'none', cursor: 'pointer', textAlign: 'left',
                }}
                onMouseEnter={e => { if (o.id !== value) e.currentTarget.style.background = 'var(--bg-hover)' }}
                onMouseLeave={e => { if (o.id !== value) e.currentTarget.style.background = 'transparent' }}>
                {o.color && (
                  <span style={{ width: 10, height: 10, borderRadius: '50%', background: o.color, flexShrink: 0 }} />
                )}
                <div style={{ minWidth: 0 }}>
                  <p style={{ margin: 0, fontSize: 12, fontWeight: 500, color: 'var(--t1)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {o.name || o.email}
                  </p>
                  {o.email && o.name && (
                    <p style={{ margin: 0, fontSize: 10, color: 'var(--t4)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {o.email}
                    </p>
                  )}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ── Add / Edit Rule Modal ─────────────────────────────────────────────────────

// How a plain-text keyword matches. Regex patterns ignore it.
function MatchModePicker({ value, onChange }) {
  return (
    <div className="mt-3">
      <label className="field-label">Match</label>
      <div className="flex gap-4">
        {[['exact', 'Exact word'], ['contains', 'Contains']].map(([mode, label]) => (
          <label key={mode} className="radio-label">
            <input type="radio" name="matchMode" value={mode}
              checked={value === mode} onChange={() => onChange(mode)} className="accent-blue-600" />
            {label}
          </label>
        ))}
      </div>
      <p className="text-[11px] mt-1.5" style={{ color: 'var(--t5)' }}>
        {value === 'exact'
          ? 'Matches the whole word or phrase only: "hell" does not match "hello".'
          : 'Matches anywhere, including inside longer words: "hell" also matches "hello".'}
      </p>
    </div>
  )
}

function RuleModal({ rule, onClose, onSaved, existingKeywords = [], onEditExisting }) {
  const isEdit = !!rule

  // Core
  const [ruleType, setRuleType] = useState(rule?.rule_type || 'keyword')
  const [action,   setAction]   = useState(rule?.action    || 'warn')
  const [notify,   setNotify]   = useState(rule?.notify    || 'none')
  const [note,     setNote]     = useState(rule?.note      || '')
  const [matchMode, setMatchMode] = useState(rule?.match_mode || 'exact')
  const [saving,      setSaving]      = useState(false)
  const [error,       setError]       = useState('')
  const [conflictId,  setConflictId]  = useState(null)

  // Scope
  const [scope,        setScope]        = useState(rule?.scope    || 'org')
  const [scopeId,      setScopeId]      = useState(rule?.scope_id || null)
  const [groupOptions, setGroupOptions] = useState([])
  const [userOptions,  setUserOptions]  = useState([])
  const [scopeLoading, setScopeLoading] = useState(false)

  // Load options when scope changes to group/user
  useEffect(() => {
    if (scope === 'group' && groupOptions.length === 0) {
      setScopeLoading(true)
      api.get('/groups').then(({ data }) => {
        setGroupOptions((data.groups || data || []).map(g => ({ id: g.id, name: g.name, color: g.color })))
      }).catch(() => {}).finally(() => setScopeLoading(false))
    }
    if (scope === 'user' && userOptions.length === 0) {
      setScopeLoading(true)
      api.get('/users?limit=200').then(({ data }) => {
        setUserOptions((data.users || data || []).map(u => ({ id: u.id, name: u.name, email: u.email })))
      }).catch(() => {}).finally(() => setScopeLoading(false))
    }
    // Reset scopeId when scope type changes
    setScopeId(null)
  }, [scope])

  // Keyword type
  const [keywords, setKeywords] = useState(
    rule?.rule_type === 'keyword' ? [rule.keyword] : []
  )

  // PII type
  const [piiSubtype, setPiiSubtype] = useState(() =>
    rule?.rule_type === 'pii' ? detectPiiSubtype(rule.keyword) : PII_SUBTYPES[0]
  )
  const [customPiiMode,     setCustomPiiMode]     = useState('keyword')
  const [customPiiKeywords, setCustomPiiKeywords] = useState(() =>
    rule?.rule_type === 'pii' && !PII_PATTERNS[detectPiiSubtype(rule.keyword)]
      ? [rule.keyword] : []
  )
  const [customPiiRegex, setCustomPiiRegex] = useState('')

  // Code type
  const [codeLanguage,  setCodeLanguage]  = useState('Any')
  const [codePatterns,  setCodePatterns]  = useState(rule?.rule_type === 'code' ? [rule.keyword] : [])

  // Regex type
  const [regexPattern, setRegexPattern] = useState(rule?.rule_type === 'regex' ? (rule.keyword || '') : '')

  // PII pattern copy
  const [piiPatternCopied, setPiiPatternCopied] = useState(false)
  const copyTimeoutRef = useRef(null)

  function copyPiiPattern() {
    navigator.clipboard.writeText(PII_PATTERNS[piiSubtype] || '').then(() => {
      setPiiPatternCopied(true)
      clearTimeout(copyTimeoutRef.current)
      copyTimeoutRef.current = setTimeout(() => setPiiPatternCopied(false), 2000)
    })
  }

  const canSave = !saving && (() => {
    if (scope !== 'org' && !scopeId) return false
    if (ruleType === 'keyword') return keywords.length > 0
    if (ruleType === 'regex')   return regexPattern.trim().length > 0
    if (ruleType === 'code')    return codePatterns.length > 0
    if (ruleType === 'pii' && piiSubtype === 'Custom') {
      return customPiiMode === 'keyword' ? customPiiKeywords.length > 0 : customPiiRegex.trim().length > 0
    }
    return true
  })()

  async function handleSave(e) {
    e.preventDefault()
    if (!canSave) return
    setSaving(true)
    setError('')

    try {
      const base = { action, note: note.trim() || null, rule_type: ruleType, notify, scope, scope_id: scopeId, match_mode: matchMode }

      let singleKw = null
      let batchKws = null

      if (ruleType === 'keyword') {
        if (isEdit) singleKw = keywords[0] || ''
        else        batchKws = keywords
      } else if (ruleType === 'pii') {
        if (piiSubtype === 'Custom') {
          if (customPiiMode === 'keyword') {
            if (isEdit) singleKw = customPiiKeywords[0] || ''
            else        batchKws = customPiiKeywords
          } else {
            singleKw = customPiiRegex.trim()
          }
          base.label = 'Custom'
        } else {
          singleKw = PII_PATTERNS[piiSubtype]
          base.label = piiSubtype
        }
      } else if (ruleType === 'code') {
        if (isEdit) singleKw = codePatterns[0] || ''
        else        batchKws = codePatterns
      } else if (ruleType === 'regex') {
        singleKw = regexPattern.trim()
      } else {
        singleKw = 'file_upload'
      }

      if (isEdit) {
        await api.patch(`/rules/${rule.id}`, { ...base, keyword: singleKw })
      } else if (batchKws) {
        await api.post('/rules/batch', { ...base, keywords: batchKws })
      } else {
        await api.post('/rules', { ...base, keyword: singleKw })
      }

      onSaved()
      onClose()
    } catch (err) {
      const data = err.response?.data
      if (err.response?.status === 409 && data?.existing_id) {
        setConflictId(data.existing_id)
        setError(data.error || 'A duplicate rule already exists.')
      } else {
        setError(data?.error || 'Failed to save rule.')
      }
    } finally {
      setSaving(false)
    }
  }

  function changeRuleType(t) { setRuleType(t); setError(''); setConflictId(null) }

  return (
    <Modal title={isEdit ? 'Edit Rule' : 'Add Rule'} onClose={onClose}>
      <form onSubmit={handleSave} className="space-y-5">
        {error && (
          <div className="rounded-lg p-3" style={{ background: '#fef2f2', border: '1px solid #fecaca' }}>
            <p className="text-xs" style={{ color: '#991b1b' }}>{error}</p>
            {conflictId && onEditExisting && (
              <button
                type="button"
                onClick={() => { onClose(); onEditExisting(conflictId) }}
                className="text-xs font-semibold mt-1.5 underline"
                style={{ color: '#dc2626' }}
              >
                Edit existing rule →
              </button>
            )}
          </div>
        )}

        {/* ── Rule Type pills ── */}
        <div>
          <label className="field-label">Rule Type</label>
          <div className="flex flex-wrap gap-2 mt-1">
            {RULE_TYPES.map(t => (
              <button key={t.value} type="button" onClick={() => changeRuleType(t.value)}
                className={`rule-type-btn${ruleType === t.value ? ' rule-type-btn-active' : ''}`}>
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* ── Type-specific content (keyed so it fades in on type change) ── */}
        <div key={ruleType} className="animate-fade-in space-y-4">

          {/* KEYWORD — tag/pill input */}
          {ruleType === 'keyword' && (
            <div>
              <label className="field-label">Keyword / Pattern</label>
              {isEdit ? (
                <input
                  value={keywords[0] || ''}
                  onChange={e => setKeywords([e.target.value])}
                  className="field-input"
                  placeholder="e.g. credit card"
                />
              ) : (
                <TagInput
                  tags={keywords}
                  setTags={setKeywords}
                  existingKeywords={existingKeywords}
                  placeholder="Type a keyword and press Enter or comma…"
                />
              )}
              <MatchModePicker value={matchMode} onChange={setMatchMode} />
            </div>
          )}

          {/* PII */}
          {ruleType === 'pii' && (
            <div className="space-y-3">
              <div>
                <label className="field-label">PII Type</label>
                <CustomSelect
                  value={piiSubtype}
                  onChange={setPiiSubtype}
                  options={PII_SUBTYPES}
                />
              </div>

              {/* Known pattern — read-only preview with copy */}
              {piiSubtype !== 'Custom' && PII_PATTERNS[piiSubtype] && (
                <div>
                  <label className="field-label flex items-center gap-1.5">
                    Auto-detected pattern
                    <Lock size={9} className="form-label-optional" />
                  </label>
                  <div className="relative">
                    <input
                      readOnly
                      value={PII_PATTERNS[piiSubtype]}
                      className="field-input text-xs pr-8 pii-pattern-input"
                    />
                    <button
                      type="button"
                      onClick={copyPiiPattern}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded transition-colors"
                      style={{ color: piiPatternCopied ? '#84cc16' : 'var(--t5)' }}
                      title={piiPatternCopied ? 'Copied!' : 'Copy pattern'}
                    >
                      {piiPatternCopied ? <Check size={12} /> : <Copy size={12} />}
                    </button>
                  </div>
                </div>
              )}

              {/* Custom PII */}
              {piiSubtype === 'Custom' && (
                <div className="space-y-3">
                  <div className="flex gap-4">
                    {[['keyword', 'Simple keyword or phrase'], ['regex', 'Regex pattern']].map(([mode, label]) => (
                      <label key={mode} className="radio-label">
                        <input type="radio" name="customPiiMode" value={mode}
                          checked={customPiiMode === mode}
                          onChange={() => setCustomPiiMode(mode)}
                          className="accent-blue-600"
                        />
                        {label}
                      </label>
                    ))}
                  </div>

                  {customPiiMode === 'keyword' && (
                    <TagInput
                      tags={customPiiKeywords}
                      setTags={setCustomPiiKeywords}
                      existingKeywords={existingKeywords}
                      placeholder="Type a keyword and press Enter or comma…"
                    />
                  )}
                  {customPiiMode === 'keyword' && <MatchModePicker value={matchMode} onChange={setMatchMode} />}

                  {customPiiMode === 'regex' && (
                    <RegexInput
                      value={customPiiRegex}
                      onChange={setCustomPiiRegex}
                    />
                  )}
                </div>
              )}
            </div>
          )}

          {/* FILE UPLOAD — info banner */}
          {ruleType === 'file' && (
            <div className="rule-file-banner">
              <Info size={14} className="rule-file-banner-icon" />
              <p className="rule-file-banner-text">
                This rule will trigger when any file or image is uploaded to an LLM.
              </p>
            </div>
          )}

          {/* CODE */}
          {ruleType === 'code' && (
            <div className="space-y-3">
              <div>
                <label className="field-label">Language</label>
                <CustomSelect
                  value={codeLanguage}
                  onChange={setCodeLanguage}
                  options={CODE_LANGUAGES}
                />
              </div>
              <div>
                <label className="field-label">Pattern</label>
                {isEdit ? (
                  <input
                    value={codePatterns[0] || ''}
                    onChange={e => setCodePatterns([e.target.value])}
                    className="field-input"
                    placeholder={getCodePlaceholder(codeLanguage)}
                  />
                ) : (
                  <TagInput
                    tags={codePatterns}
                    setTags={setCodePatterns}
                    placeholder={`${getCodePlaceholder(codeLanguage)} — press Enter to add`}
                    itemLabel="pattern"
                    itemVerb="matched"
                  />
                )}
              </div>
            </div>
          )}

          {/* REGEX — live test area */}
          {ruleType === 'regex' && (
            <div>
              <label className="field-label">Regex Pattern</label>
              <RegexInput value={regexPattern} onChange={setRegexPattern} />
            </div>
          )}
        </div>

        {/* ── Action ── */}
        <div>
          <label className="field-label">Action</label>
          <PillToggle segments={ACTION_SEGMENTS} value={action} saving={saving} onChange={setAction} />
        </div>

        {/* ── Applies To ── */}
        <div>
          <label className="field-label">Applies To</label>
          <PillToggle segments={SCOPE_SEGMENTS} value={scope} saving={saving} onChange={setScope} />
          {scope === 'group' && (
            <div style={{ marginTop: 8 }}>
              <ScopeSelect
                value={scopeId}
                onChange={setScopeId}
                options={groupOptions}
                placeholder="Select a group…"
                loading={scopeLoading}
              />
            </div>
          )}
          {scope === 'user' && (
            <div style={{ marginTop: 8 }}>
              <ScopeSelect
                value={scopeId}
                onChange={setScopeId}
                options={userOptions}
                placeholder="Search users…"
                loading={scopeLoading}
              />
            </div>
          )}
        </div>

        {/* ── Notify ── */}
        <div>
          <label className="field-label">Notify</label>
          <PillToggle segments={NOTIFY_SEGMENTS} value={notify} saving={saving} onChange={setNotify} />
        </div>

        {/* ── Note ── */}
        <div>
          <label className="field-label">
            Note <span className="form-label-optional">(optional)</span>
          </label>
          <input value={note} onChange={e => setNote(e.target.value)}
            className="field-input" placeholder="Internal note" />
        </div>

        {/* ── Buttons ── */}
        <div className="flex gap-2 pt-1">
          <button type="button" onClick={onClose} className="modal-btn-cancel">
            Cancel
          </button>
          <button type="submit" disabled={!canSave} className="modal-btn-save">
            {saving ? (
              <>
                <span className="btn-spinner" />
                Saving…
              </>
            ) : (
              isEdit ? 'Save Changes' : 'Save Rule'
            )}
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ── Delete Confirm Modal ──────────────────────────────────────────────────────

function DeleteModal({ rule, onClose, onDeleted }) {
  const [deleting, setDeleting] = useState(false)
  const displayName = rule.rule_type === 'file' ? 'File Upload' : rule.keyword

  async function confirm() {
    setDeleting(true)
    try { await api.delete(`/rules/${rule.id}`); onDeleted(); onClose() }
    finally { setDeleting(false) }
  }

  return (
    <Modal title="Delete Rule" onClose={onClose}>
      <p className="text-sm mb-5" style={{ color: 'var(--t2)' }}>
        Delete rule{' '}
        <span className="font-mono" style={{ color: 'var(--accent)' }}>"{displayName}"</span>?
        {' '}This cannot be undone.
      </p>
      <div className="flex gap-2">
        <button onClick={onClose}
          className="flex-1 py-2 rounded-lg text-sm transition-all"
          style={{ border: '1px solid var(--border-input)', color: 'var(--t3)' }}>
          Cancel
        </button>
        <button onClick={confirm} disabled={deleting}
          className="flex-1 py-2 rounded-lg bg-danger/80 text-white font-semibold text-sm hover:bg-danger transition-all disabled:opacity-50">
          {deleting ? 'Deleting…' : 'Delete'}
        </button>
      </div>
    </Modal>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function Rules() {
  const [rules,        setRules]        = useState([])
  const [loading,      setLoading]      = useState(true)
  const [showAdd,      setShowAdd]      = useState(false)
  const [editTarget,   setEditTarget]   = useState(null)
  const [delTarget,    setDelTarget]    = useState(null)
  const [search,       setSearch]       = useState('')
  const [actionFilter, setActionFilter] = useState('')
  const [typeFilter,   setTypeFilter]   = useState('')
  const [selectedIds,  setSelectedIds]  = useState(new Set())
  const [hoveredRowId, setHoveredRowId] = useState(null)
  const [sortCol,      setSortCol]      = useState('')
  const [sortDir,      setSortDir]      = useState('asc')
  const masterCheckRef = useRef(null)

  const [total, setTotal] = useState(0)

  const load = useCallback(() => {
    setLoading(true)
    const params = new URLSearchParams()
    if (search)       params.set('search', search)
    if (actionFilter) params.set('action', actionFilter)
    if (typeFilter)   params.set('type',   typeFilter)
    api.get(`/rules?${params}`)
      .then(r => { setRules(r.data.rules); setTotal(r.data.total ?? r.data.rules.length) })
      .finally(() => setLoading(false))
  }, [search, actionFilter, typeFilter])

  // Debounce: 300ms delay on search/filter changes; immediate on mount
  useEffect(() => {
    const timer = setTimeout(load, 300)
    return () => clearTimeout(timer)
  }, [load])

  // Clear selection when filters change
  useEffect(() => { setSelectedIds(new Set()) }, [search, actionFilter, typeFilter])

  const existingKeywords = rules.map(r => r.keyword.toLowerCase())

  function toggleSort(col) {
    if (sortCol === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortCol(col); setSortDir('asc') }
  }

  // Sorting only — filtering is done by the backend
  const sortedFiltered = useMemo(() => {
    if (!sortCol) return rules
    return [...rules].sort((a, b) => {
      let va = '', vb = ''
      if (sortCol === 'keyword')    { va = a.keyword    || ''; vb = b.keyword    || '' }
      if (sortCol === 'action')     { va = a.action     || ''; vb = b.action     || '' }
      if (sortCol === 'rule_type')  { va = a.rule_type  || ''; vb = b.rule_type  || '' }
      if (sortCol === 'created_at') { va = a.created_at || ''; vb = b.created_at || '' }
      return sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va)
    })
  }, [rules, sortCol, sortDir])

  const allSelected  = rules.length > 0 && selectedIds.size === rules.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < rules.length

  useEffect(() => {
    if (masterCheckRef.current) masterCheckRef.current.indeterminate = someSelected
  }, [someSelected])

  function toggleRow(id) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  function toggleAll() {
    setSelectedIds(allSelected || someSelected ? new Set() : new Set(rules.map(r => r.id)))
  }

  async function handleBulkDelete() {
    if (!selectedIds.size) return
    try {
      await api.delete('/rules/bulk', { data: { ids: Array.from(selectedIds) } })
      setSelectedIds(new Set())
      load()
    } catch (err) { console.error(err) }
  }

  return (
    <div className="p-6 animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-lg font-semibold" style={{ color: 'var(--t1)' }}>Rules</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--t3)' }}>{total} active rule{total !== 1 ? 's' : ''}</p>
        </div>







        <button onClick={() => setShowAdd(true)} className="btn btn-primary">
          <Plus size={14} />
          Add Rule
        </button>
      </div>

      {/* Search + count */}
      <div className="flex items-center gap-3 mb-3">
        <div className="relative flex-1 max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--t4)' }} />
          <input value={search} onChange={e => setSearch(e.target.value)}
            className="field-input with-icon" placeholder="Search by keyword…" />
        </div>
        <span className="text-xs font-mono ml-auto shrink-0" style={{ color: 'var(--t5)' }}>
          {total} rule{total !== 1 ? 's' : ''}
        </span>
      </div>

      {/* Bulk action bar */}
      {selectedIds.size > 0 && (
        <div className="flex items-center gap-4 px-4 py-2.5 rounded-lg mb-3 animate-fade-in"
          style={{ background: 'rgba(37,99,235,0.07)', border: '1px solid rgba(37,99,235,0.18)' }}>
          <span className="text-sm font-medium" style={{ color: 'var(--t2)' }}>
            {selectedIds.size} rule{selectedIds.size !== 1 ? 's' : ''} selected
          </span>
          <button onClick={handleBulkDelete}
            className="text-sm font-semibold transition-opacity hover:opacity-70"
            style={{ color: '#ef4444' }}>
            Delete Selected
          </button>
          <button onClick={() => setSelectedIds(new Set())}
            className="text-xs transition-opacity hover:opacity-60"
            style={{ color: 'var(--t4)' }}>
            Clear Selection
          </button>
        </div>
      )}

      {/* Table */}
      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border)' }}>
              <th className="px-4 py-3 w-10">
                <input ref={masterCheckRef} type="checkbox"
                  checked={allSelected} onChange={toggleAll}
                  className="rounded cursor-pointer accent-blue-600" />
              </th>
              {/* Type — filterable */}
              <th className="px-4 py-3 text-left text-[10px] uppercase tracking-widest font-medium"
                style={{ color: 'var(--t4)', userSelect: 'none' }}>
                <span className="inline-flex items-center">
                  Type
                  <ColFilter value={typeFilter} onChange={setTypeFilter} options={[
                    { value: '', label: 'All Types' },
                    { value: 'keyword', label: 'Keyword' },
                    { value: 'pii',     label: 'PII' },
                    { value: 'file',    label: 'File Upload' },
                    { value: 'code',    label: 'Code' },
                    { value: 'regex',   label: 'Regex' },
                  ]} />
                </span>
              </th>
              {/* Keyword — sortable */}
              <th className="px-4 py-3 text-left text-[10px] uppercase tracking-widest font-medium"
                style={{ color: 'var(--t4)', cursor: 'pointer', userSelect: 'none' }}
                onClick={() => toggleSort('keyword')}>
                <span className="inline-flex items-center">
                  Keyword <SortIcon col="keyword" sortCol={sortCol} sortDir={sortDir} />
                </span>
              </th>
              {/* Action — sortable + filterable */}
              <th className="px-4 py-3 text-left text-[10px] uppercase tracking-widest font-medium"
                style={{ color: 'var(--t4)', cursor: 'pointer', userSelect: 'none' }}
                onClick={() => toggleSort('action')}>
                <span className="inline-flex items-center">
                  Action <SortIcon col="action" sortCol={sortCol} sortDir={sortDir} />
                  <ColFilter value={actionFilter} onChange={setActionFilter} options={[
                    { value: '', label: 'All Actions' },
                    { value: 'hard_block',  label: 'Hard Block' },
                    { value: 'warn',        label: 'Warn' },
                    { value: 'silent_log',  label: 'Silent Log' },
                    { value: 'redact',      label: 'Redact' },
                  ]} />
                </span>
              </th>
              {/* Note */}
              <th className="px-4 py-3 text-left text-[10px] uppercase tracking-widest font-medium"
                style={{ color: 'var(--t4)' }}>Note</th>
              {/* Scope */}
              <th className="px-4 py-3 text-left text-[10px] uppercase tracking-widest font-medium"
                style={{ color: 'var(--t4)' }}>Scope</th>
              {/* Created — sortable */}
              <th className="px-4 py-3 text-left text-[10px] uppercase tracking-widest font-medium"
                style={{ color: 'var(--t4)', cursor: 'pointer', userSelect: 'none' }}
                onClick={() => toggleSort('created_at')}>
                <span className="inline-flex items-center">
                  Created <SortIcon col="created_at" sortCol={sortCol} sortDir={sortDir} />
                </span>
              </th>
              <th style={{ width: 80 }} />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={8} className="px-4 py-8 text-center text-xs font-mono animate-pulse"
                      style={{ color: 'var(--t5)' }}>Loading…</td></tr>
            ) : rules.length === 0 ? (
              <tr><td colSpan={8} className="px-4 py-8 text-center text-xs" style={{ color: 'var(--t5)' }}>
                {total === 0 && !search && !actionFilter && !typeFilter ? 'No rules yet. Add one above.' : 'No rules match your search.'}
              </td></tr>
            ) : sortedFiltered.map((r, i) => {
              const isHovered  = hoveredRowId === r.id
              const isSelected = selectedIds.has(r.id)
              const badge      = TYPE_BADGE_STYLES[r.rule_type] || TYPE_BADGE_STYLES.keyword
              return (
                <tr key={r.id}
                  onMouseEnter={() => setHoveredRowId(r.id)}
                  onMouseLeave={() => setHoveredRowId(null)}
                  style={{
                    borderBottom:    '1px solid var(--border)',
                    height:          '52px',
                    backgroundColor: isSelected
                      ? 'rgba(37,99,235,0.06)'
                      : isHovered
                        ? 'rgba(37,99,235,0.04)'
                        : i % 2 !== 0 ? 'rgba(0,0,0,0.02)' : 'transparent',
                    transition: 'background-color 0.12s ease',
                  }}>
                  <td className="px-4">
                    <input type="checkbox" checked={isSelected} onChange={() => toggleRow(r.id)}
                      className="rounded cursor-pointer accent-blue-600" />
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-medium border tracking-wide uppercase"
                      style={{ background: badge.bg, color: badge.color, borderColor: badge.border }}>
                      {TYPE_LABELS[r.rule_type] || 'Keyword'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {(() => {
                      const { label, pattern } = resolveKeywordDisplay(r)
                      return label ? (
                        <div>
                          <div className="text-sm font-medium" style={{ color: 'var(--t1)' }}>{label}</div>
                          <div className="font-mono text-[10px] truncate max-w-[220px]" style={{ color: 'var(--t5)' }}>{pattern}</div>
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-2">
                          <span className="font-mono text-sm" style={{ color: 'var(--t1)' }}>{pattern}</span>
                          {r.match_mode === 'contains' && r.rule_type !== 'regex' && r.rule_type !== 'file' && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded border"
                                  title="Matches inside longer words"
                                  style={{ color: 'var(--t4)', borderColor: 'var(--border)' }}>contains</span>
                          )}
                        </span>
                      )
                    })()}
                  </td>
                  <td className="px-4 py-3"><Badge value={r.action} /></td>
                  <td className="px-4 py-3 text-xs max-w-[180px] truncate" style={{ color: 'var(--t3)' }}>
                    {r.note || '—'}
                  </td>
                  <td className="px-4 py-3">
                    {(!r.scope || r.scope === 'org') ? (
                      <span style={{ fontSize: 11, color: '#9ca3af' }}>🌐 Everyone</span>
                    ) : r.scope === 'group' ? (
                      <span style={{
                        display: 'inline-flex', alignItems: 'center', gap: 4,
                        fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 99,
                        background: (r.scope_color || '#2563eb') + '18',
                        color: r.scope_color || '#2563eb',
                        border: '1px solid ' + (r.scope_color || '#2563eb') + '44',
                      }}>
                        👥 {r.scope_label || 'Group'}
                      </span>
                    ) : (
                      <span style={{
                        display: 'inline-flex', alignItems: 'center', gap: 4,
                        fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 99,
                        background: '#dcfce7', color: '#16a34a', border: '1px solid #bbf7d0',
                      }}>
                        👤 {r.scope_label || 'User'}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px]" style={{ color: 'var(--t5)' }}>
                    {new Date(r.created_at).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1">
                      <button onClick={() => setEditTarget(r)}
                        className="p-1.5 rounded-md transition-colors"
                        style={{ color: '#6b7280' }}
                        onMouseEnter={e => { e.currentTarget.style.color = '#16a34a'; e.currentTarget.style.background = '#f0fdf4' }}
                        onMouseLeave={e => { e.currentTarget.style.color = '#6b7280'; e.currentTarget.style.background = '' }}
                        title="Edit rule">
                        <Pencil size={13} />
                      </button>
                      <button onClick={() => setDelTarget(r)}
                        className="p-1.5 rounded-md transition-colors"
                        style={{ color: '#6b7280' }}
                        onMouseEnter={e => { e.currentTarget.style.color = '#dc2626'; e.currentTarget.style.background = '#fef2f2' }}
                        onMouseLeave={e => { e.currentTarget.style.color = '#6b7280'; e.currentTarget.style.background = '' }}
                        title="Delete rule">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {showAdd    && <RuleModal onClose={() => setShowAdd(false)} onSaved={load} existingKeywords={existingKeywords}
                       onEditExisting={id => { setShowAdd(false); setEditTarget(rules.find(r => r.id === id) || null) }} />}
      {editTarget && <RuleModal rule={editTarget} onClose={() => setEditTarget(null)} onSaved={load}
                       existingKeywords={rules.filter(r => r.id !== editTarget.id).map(r => r.keyword.toLowerCase())} />}
      {delTarget  && <DeleteModal rule={delTarget} onClose={() => setDelTarget(null)} onDeleted={load} />}
    </div>
  )
}
