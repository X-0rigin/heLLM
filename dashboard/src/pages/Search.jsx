import { useState, useEffect, useCallback } from 'react'
import { useSearchParams, useNavigate, Link } from 'react-router-dom'
import { Search, Users, Shield, AlertTriangle, ArrowRight } from 'lucide-react'
import api from '../lib/api'
import Badge from '../components/Badge'
import { llmFromUrl, relativeTime, getFriendlyKeyword, SeverityDot, LLMIcon } from '../lib/violationUtils'

// ── Constants ──────────────────────────────────────────────────────────────────

const ROLE_META = {
  owner:    { label: 'Owner',    bg: 'rgba(168,85,247,0.1)',  color: '#a855f7', border: 'rgba(168,85,247,0.25)'  },
  admin:    { label: 'Admin',    bg: 'rgba(22,163,74,0.1)',   color: '#16a34a', border: 'rgba(22,163,74,0.25)'   },
  manager:  { label: 'Manager', bg: 'rgba(37,99,235,0.1)',   color: '#2563eb', border: 'rgba(37,99,235,0.25)'   },
  employee: { label: 'Employee',bg: 'rgba(107,114,128,0.1)', color: '#6b7280', border: 'rgba(107,114,128,0.25)' },
}

const ACTION_META = {
  hard_block: { bg: '#fef2f2', color: '#991b1b', border: '#fecaca', label: 'Blocked'  },
  warn:        { bg: '#fffbeb', color: '#92400e', border: '#fde68a', label: 'Warn'     },
  silent_log:  { bg: '#eff6ff', color: '#1e40af', border: '#bfdbfe', label: 'Log'      },
  redact:      { bg: '#f0fdfa', color: '#134e4a', border: '#99f6e4', label: 'Redact'   },
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function initials(name, email) {
  const src = name || email || '?'
  const parts = src.trim().split(/\s+/)
  if (parts.length === 1) return parts[0][0].toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

function highlight(text, query) {
  if (!text || !query) return text || '—'
  const tokens = query.trim().split(/\s+/).filter(Boolean)
  if (!tokens.length) return text
  const pattern = new RegExp(`(${tokens.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')
  const parts = text.split(pattern)
  return parts.map((p, i) =>
    pattern.test(p)
      ? <mark key={i} style={{ background: 'rgba(37,99,235,0.12)', color: '#1d4ed8', borderRadius: 3, padding: '0 2px', fontWeight: 600 }}>{p}</mark>
      : p
  )
}

// ── Section header ─────────────────────────────────────────────────────────────

function SectionHead({ icon: Icon, label, count, to }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Icon size={15} style={{ color: 'var(--t3)' }} />
        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--t3)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
          {label}
        </span>
        <span style={{
          fontSize: 10, fontWeight: 600,
          padding: '1px 7px', borderRadius: 99,
          background: 'var(--bg-input)', color: 'var(--t4)',
          border: '1px solid var(--border-input)',
        }}>
          {count}
        </span>
      </div>
      <Link to={to} style={{ fontSize: 12, color: 'var(--accent)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 3, fontWeight: 500 }}
        onMouseEnter={e => e.currentTarget.style.opacity = '0.7'}
        onMouseLeave={e => e.currentTarget.style.opacity = '1'}>
        View all <ArrowRight size={11} />
      </Link>
    </div>
  )
}

// ── Result cards ───────────────────────────────────────────────────────────────

function UserCard({ user, query, onClick }) {
  const meta = ROLE_META[user.role] ?? ROLE_META.employee
  return (
    <div onClick={onClick}
      className="flex items-center gap-3 px-4 py-3 rounded-xl cursor-pointer transition-all"
      style={{ border: '1px solid var(--border)', background: 'var(--bg-card)' }}
      onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--accent-border)'}
      onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--border)'}>

      {/* Avatar */}
      <div style={{
        width: 36, height: 36, borderRadius: '50%', flexShrink: 0,
        background: meta.color + '22', color: meta.color,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 13, fontWeight: 700,
      }}>
        {initials(user.name, user.email)}
      </div>

      {/* Info */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--t1)', marginBottom: 2 }}>
          {highlight(user.name || '(no name)', query)}
        </p>
        <p style={{ fontSize: 12, color: 'var(--t4)' }}>
          {highlight(user.email, query)}
        </p>
      </div>

      {/* Role badge */}
      <span style={{
        fontSize: 10, fontWeight: 600, padding: '2px 8px', borderRadius: 99,
        background: meta.bg, color: meta.color, border: `1px solid ${meta.border}`,
        textTransform: 'uppercase', letterSpacing: '0.05em', whiteSpace: 'nowrap', flexShrink: 0,
      }}>
        {meta.label}
      </span>

      {/* Score dots */}
      <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
        {Array.from({ length: Math.min(user.score, 4) }).map((_, i) => (
          <span key={i} style={{ width: 5, height: 5, borderRadius: '50%', background: '#2563eb', opacity: 0.4 + i * 0.15 }} />
        ))}
      </div>

      <ArrowRight size={13} style={{ color: 'var(--t5)', flexShrink: 0 }} />
    </div>
  )
}

function ViolationCard({ v, query, onClick }) {
  const llmName = llmFromUrl(v.url || '')
  const actionMeta = ACTION_META[v.action] ?? ACTION_META.silent_log
  return (
    <div onClick={onClick}
      className="flex items-start gap-3 px-4 py-3 rounded-xl cursor-pointer transition-all"
      style={{ border: '1px solid var(--border)', background: 'var(--bg-card)' }}
      onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--accent-border)'}
      onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--border)'}>

      <div style={{ paddingTop: 3, flexShrink: 0 }}>
        <SeverityDot action={v.action} size={9} />
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--t1)', fontFamily: 'monospace' }}>
            {highlight(getFriendlyKeyword(v.keyword), query)}
          </span>
          <span style={{
            fontSize: 10, fontWeight: 600, padding: '1px 7px', borderRadius: 99,
            background: actionMeta.bg, color: actionMeta.color, border: `1px solid ${actionMeta.border}`,
            textTransform: 'uppercase', letterSpacing: '0.04em',
          }}>
            {actionMeta.label}
          </span>
        </div>
        {v.snippet && (
          <p style={{ fontSize: 11, color: 'var(--t4)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 480 }}>
            {highlight(v.snippet.slice(0, 100), query)}
          </p>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4 }}>
          {llmName && (
            <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--t4)' }}>
              <LLMIcon name={llmName} />{llmName}
            </span>
          )}
          {v.user_email && (
            <span style={{ fontSize: 11, color: 'var(--t4)', fontFamily: 'monospace' }}>{v.user_email}</span>
          )}
          <span style={{ fontSize: 11, color: 'var(--t5)', fontFamily: 'monospace' }}>
            {v.created_at ? relativeTime(v.created_at) : '—'}
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 2, flexShrink: 0, paddingTop: 3 }}>
        {Array.from({ length: Math.min(v.score, 4) }).map((_, i) => (
          <span key={i} style={{ width: 5, height: 5, borderRadius: '50%', background: '#2563eb', opacity: 0.4 + i * 0.15 }} />
        ))}
      </div>

      <ArrowRight size={13} style={{ color: 'var(--t5)', flexShrink: 0, marginTop: 3 }} />
    </div>
  )
}

function RuleCard({ rule, query, onClick }) {
  return (
    <div onClick={onClick}
      className="flex items-center gap-3 px-4 py-3 rounded-xl cursor-pointer transition-all"
      style={{ border: '1px solid var(--border)', background: 'var(--bg-card)' }}
      onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--accent-border)'}
      onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--border)'}>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: rule.note ? 4 : 0 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--t1)', fontFamily: 'monospace' }}>
            {highlight(rule.keyword, query)}
          </span>
          <Badge value={rule.action} />
          <span style={{
            fontSize: 10, fontWeight: 600, padding: '1px 7px', borderRadius: 4,
            background: 'var(--bg-input)', color: 'var(--t3)', border: '1px solid var(--border-input)',
            textTransform: 'uppercase', letterSpacing: '0.05em',
          }}>
            {rule.rule_type}
          </span>
          {rule.label && (
            <span style={{ fontSize: 11, color: 'var(--t4)' }}>· {rule.label}</span>
          )}
        </div>
        {rule.note && (
          <p style={{ fontSize: 11, color: 'var(--t4)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 480 }}>
            {highlight(rule.note, query)}
          </p>
        )}
      </div>

      <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
        {Array.from({ length: Math.min(rule.score, 4) }).map((_, i) => (
          <span key={i} style={{ width: 5, height: 5, borderRadius: '50%', background: '#2563eb', opacity: 0.4 + i * 0.15 }} />
        ))}
      </div>

      <ArrowRight size={13} style={{ color: 'var(--t5)', flexShrink: 0 }} />
    </div>
  )
}

// ── Page ───────────────────────────────────────────────────────────────────────

export default function SearchPage() {
  const [searchParams] = useSearchParams()
  const navigate       = useNavigate()
  const query          = searchParams.get('q') || ''

  const [results,  setResults]  = useState(null)   // null = not yet loaded
  const [loading,  setLoading]  = useState(false)
  const [inputVal, setInputVal] = useState(query)

  const fetchResults = useCallback(async (q) => {
    if (!q.trim()) { setResults(null); return }
    setLoading(true)
    try {
      const { data } = await api.get(`/search?q=${encodeURIComponent(q.trim())}`)
      setResults(data)
    } catch { setResults({ users: [], violations: [], rules: [] }) }
    finally { setLoading(false) }
  }, [])

  // Fetch when URL query changes
  useEffect(() => { setInputVal(query); fetchResults(query) }, [query, fetchResults])

  function handleSearch(e) {
    e.preventDefault()
    const q = inputVal.trim()
    if (q) navigate(`/search?q=${encodeURIComponent(q)}`)
  }

  const total = results
    ? results.users.length + results.violations.length + results.rules.length
    : 0

  return (
    <div className="p-6 animate-fade-in" style={{ maxWidth: 800, margin: '0 auto' }}>

      {/* ── Search input ── */}
      <form onSubmit={handleSearch} style={{ marginBottom: 28 }}>
        <div style={{
          display: 'flex', alignItems: 'center', gap: 10,
          background: 'var(--bg-card)', border: '1.5px solid var(--accent-border)',
          borderRadius: 12, padding: '10px 16px',
          boxShadow: '0 0 0 3px rgba(37,99,235,0.08)',
        }}>
          <Search size={16} style={{ color: 'var(--t4)', flexShrink: 0 }} />
          <input
            autoFocus
            value={inputVal}
            onChange={e => setInputVal(e.target.value)}
            placeholder="Search violations, users, rules…"
            style={{
              flex: 1, border: 'none', background: 'transparent', outline: 'none',
              fontSize: 15, color: 'var(--t1)',
            }}
          />
          {inputVal && (
            <button type="submit"
              style={{ padding: '5px 14px', borderRadius: 8, fontSize: 12, fontWeight: 600, background: '#2563eb', color: '#fff', border: 'none', cursor: 'pointer' }}>
              Search
            </button>
          )}
        </div>
      </form>

      {/* ── Status line ── */}
      {query && !loading && results && (
        <p style={{ fontSize: 12, color: 'var(--t4)', marginBottom: 24 }}>
          {total === 0
            ? <>No results for <strong style={{ color: 'var(--t2)' }}>"{query}"</strong></>
            : <>{total} result{total !== 1 ? 's' : ''} for <strong style={{ color: 'var(--t2)' }}>"{query}"</strong></>
          }
        </p>
      )}

      {/* ── Loading ── */}
      {loading && (
        <div style={{ textAlign: 'center', padding: 48, color: 'var(--t4)', fontSize: 13 }}>
          Searching…
        </div>
      )}

      {/* ── Empty (no query) ── */}
      {!query && !loading && (
        <div style={{ textAlign: 'center', padding: 64 }}>
          <Search size={32} style={{ color: 'var(--t5)', margin: '0 auto 12px' }} />
          <p style={{ fontSize: 14, color: 'var(--t4)' }}>Type a keyword to search across violations, users and rules</p>
          <p style={{ fontSize: 12, color: 'var(--t5)', marginTop: 6 }}>Tip: use multiple words to narrow results — e.g. "password admin"</p>
        </div>
      )}

      {/* ── Results ── */}
      {!loading && results && total === 0 && (
        <div style={{ textAlign: 'center', padding: 64 }}>
          <Search size={32} style={{ color: 'var(--t5)', margin: '0 auto 12px' }} />
          <p style={{ fontSize: 14, color: 'var(--t4)' }}>No matches found for "{query}"</p>
          <p style={{ fontSize: 12, color: 'var(--t5)', marginTop: 6 }}>Try different keywords or check the spelling</p>
        </div>
      )}

      {!loading && results && total > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>

          {/* Users */}
          {results.users.length > 0 && (
            <section>
              <SectionHead icon={Users} label="Users" count={results.users.length} to="/users" />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {results.users.map(u => (
                  <UserCard key={u.id} user={u} query={query}
                    onClick={() => navigate(`/users/${u.id}`)} />
                ))}
              </div>
            </section>
          )}

          {/* Violations */}
          {results.violations.length > 0 && (
            <section>
              <SectionHead icon={AlertTriangle} label="Violations" count={results.violations.length} to="/violations" />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {results.violations.map(v => (
                  <ViolationCard key={v.id} v={v} query={query}
                    onClick={() => navigate(`/violations?id=${v.id}`)} />
                ))}
              </div>
            </section>
          )}

          {/* Rules */}
          {results.rules.length > 0 && (
            <section>
              <SectionHead icon={Shield} label="Rules" count={results.rules.length} to="/rules" />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {results.rules.map(r => (
                  <RuleCard key={r.id} rule={r} query={query}
                    onClick={() => navigate('/rules')} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
