import { useState, useEffect, useRef, useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Search, ChevronRight, X, Users, Shield, AlertTriangle } from 'lucide-react'
import api from '../lib/api'
import { llmFromUrl, getFriendlyKeyword, SeverityDot, LLMIcon } from '../lib/violationUtils'
import NotificationsPanel  from './NotificationsPanel'
import UserProfileDropdown  from './UserProfileDropdown'

// ── Page titles ────────────────────────────────────────────────────────────────

const PAGE_TITLES = {
  '/dashboard':     'Overview',
  '/rules':         'Rules',
  '/llms':          'LLM Control',
  '/users':         'Users',
  '/groups':        'Groups',
  '/violations':    'Violations',
  '/settings':      'Settings',
  '/search':        'Search',
  '/notifications': 'Notifications',
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function useDebounce(value, delay) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(t)
  }, [value, delay])
  return debounced
}

const ROLE_COLOR = { admin: '#16a34a', manager: '#2563eb', employee: '#6b7280' }

function initials(name, email) {
  const src = name || email || '?'
  const parts = src.trim().split(/\s+/)
  if (parts.length === 1) return parts[0][0].toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

// ── Dropdown result item ───────────────────────────────────────────────────────

function DropItem({ active, onClick, children }) {
  const ref = useRef(null)
  useEffect(() => { if (active && ref.current) ref.current.scrollIntoView({ block: 'nearest' }) }, [active])
  return (
    <div ref={ref} onClick={onClick}
      style={{
        padding: '8px 12px', borderRadius: 8, cursor: 'pointer',
        background: active ? 'rgba(37,99,235,0.08)' : 'transparent',
        transition: 'background 0.1s',
      }}
      onMouseEnter={e => { if (!active) e.currentTarget.style.background = 'rgba(0,0,0,0.04)' }}
      onMouseLeave={e => { if (!active) e.currentTarget.style.background = 'transparent' }}>
      {children}
    </div>
  )
}

// ── Search dropdown ────────────────────────────────────────────────────────────

function SearchDropdown({ results, query, cursor, onNavigate }) {
  if (!results) return null

  const { users = [], violations = [], rules = [] } = results
  const total = users.length + violations.length + rules.length
  if (total === 0) {
    return (
      <p style={{ padding: '16px 12px', fontSize: 12, color: 'var(--t4)', textAlign: 'center' }}>
        No results for "{query}"
      </p>
    )
  }

  let idx = 0
  const sectionHead = (Icon, label) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 12px 4px', marginTop: 4 }}>
      <Icon size={11} style={{ color: 'var(--t4)' }} />
      <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--t4)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
        {label}
      </span>
    </div>
  )

  return (
    <>
      {users.length > 0 && (
        <>
          {sectionHead(Users, 'Users')}
          {users.slice(0, 3).map(u => {
            const itemIdx = idx++
            const color = ROLE_COLOR[u.role] ?? '#6b7280'
            return (
              <DropItem key={u.id} active={cursor === itemIdx}
                onClick={() => onNavigate(`/users/${u.id}`)}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  <div style={{
                    width: 26, height: 26, borderRadius: '50%', flexShrink: 0,
                    background: color + '22', color,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 10, fontWeight: 700,
                  }}>
                    {initials(u.name, u.email)}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--t1)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {u.name || u.email}
                    </p>
                    {u.name && (
                      <p style={{ fontSize: 11, color: 'var(--t4)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {u.email}
                      </p>
                    )}
                  </div>
                  <span style={{ marginLeft: 'auto', fontSize: 10, fontWeight: 600, padding: '1px 6px', borderRadius: 99, background: color + '15', color, flexShrink: 0, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    {u.role}
                  </span>
                </div>
              </DropItem>
            )
          })}
        </>
      )}

      {violations.length > 0 && (
        <>
          {sectionHead(AlertTriangle, 'Violations')}
          {violations.slice(0, 3).map(v => {
            const itemIdx = idx++
            const llm = llmFromUrl(v.url || '')
            return (
              <DropItem key={v.id} active={cursor === itemIdx}
                onClick={() => onNavigate('/violations')}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <SeverityDot action={v.action} size={7} />
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--t1)', fontFamily: 'monospace', flexShrink: 0 }}>
                    {getFriendlyKeyword(v.keyword)}
                  </span>
                  {llm && <span style={{ display: 'flex', alignItems: 'center', gap: 3, fontSize: 11, color: 'var(--t4)' }}><LLMIcon name={llm} />{llm}</span>}
                  {v.snippet && (
                    <span style={{ fontSize: 11, color: 'var(--t4)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                      {v.snippet.slice(0, 60)}
                    </span>
                  )}
                </div>
              </DropItem>
            )
          })}
        </>
      )}

      {rules.length > 0 && (
        <>
          {sectionHead(Shield, 'Rules')}
          {rules.slice(0, 3).map(r => {
            const itemIdx = idx++
            return (
              <DropItem key={r.id} active={cursor === itemIdx}
                onClick={() => onNavigate('/rules')}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--t1)', fontFamily: 'monospace' }}>
                    {r.keyword}
                  </span>
                  <span style={{
                    fontSize: 10, padding: '1px 6px', borderRadius: 4,
                    background: 'var(--bg-input)', color: 'var(--t4)', border: '1px solid var(--border-input)',
                    textTransform: 'uppercase', letterSpacing: '0.04em',
                  }}>
                    {r.rule_type}
                  </span>
                  {r.note && (
                    <span style={{ fontSize: 11, color: 'var(--t4)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                      {r.note}
                    </span>
                  )}
                </div>
              </DropItem>
            )
          })}
        </>
      )}

      {/* See all results */}
      <div style={{ borderTop: '1px solid var(--border)', marginTop: 6, padding: '8px 6px 2px' }}>
        <button
          onClick={() => onNavigate(`/search?q=${encodeURIComponent(query)}`)}
          style={{
            width: '100%', padding: '7px 12px', borderRadius: 8,
            background: 'var(--bg-input)', border: '1px solid var(--border-input)',
            fontSize: 12, fontWeight: 600, color: 'var(--accent)',
            cursor: 'pointer', textAlign: 'left', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          }}>
          <span>See all results for "{query}"</span>
          <ChevronRight size={12} />
        </button>
      </div>
    </>
  )
}

// ── Header ─────────────────────────────────────────────────────────────────────

export default function Header() {
  const location = useLocation()
  const navigate = useNavigate()

  // Breadcrumb title — handle dynamic routes like /users/:id
  const pathKey  = '/' + location.pathname.split('/').slice(1, 2).join('/')
  const subPages = {
    '/users':  'User Detail',
    '/groups': 'Group Detail',
    '/search': 'Search Results',
  }
  const isDetail = location.pathname.split('/').length > 2
  const title    = isDetail
    ? (subPages[pathKey] ?? PAGE_TITLES[pathKey] ?? 'heLLM')
    : (PAGE_TITLES[location.pathname] ?? 'heLLM')

  // ── Search state ────────────────────────────────────────────────────────────
  const [query,   setQuery]   = useState('')
  const [results, setResults] = useState(null)
  const [open,    setOpen]    = useState(false)
  const [cursor,  setCursor]  = useState(-1)
  const debounced = useDebounce(query, 280)
  const wrapRef   = useRef(null)
  const inputRef  = useRef(null)

  const itemCount = results
    ? Math.min(results.users?.length ?? 0, 3)
    + Math.min(results.violations?.length ?? 0, 3)
    + Math.min(results.rules?.length ?? 0, 3)
    : 0

  useEffect(() => {
    if (!debounced.trim()) { setResults(null); setOpen(false); return }
    api.get(`/search?q=${encodeURIComponent(debounced.trim())}`)
      .then(({ data }) => { setResults(data); setOpen(true); setCursor(-1) })
      .catch(() => {})
  }, [debounced])

  useEffect(() => {
    function handler(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false); setCursor(-1)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  function handleKeyDown(e) {
    if (!open) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setCursor(c => Math.min(c + 1, itemCount - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setCursor(c => Math.max(c - 1, -1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (cursor === -1 || !results) {
        goTo(`/search?q=${encodeURIComponent(query.trim())}`)
      } else {
        const flat = [
          ...(results.users?.slice(0, 3).map(u => `/users/${u.id}`)    ?? []),
          ...(results.violations?.slice(0, 3).map(() => '/violations') ?? []),
          ...(results.rules?.slice(0, 3).map(() => '/rules')           ?? []),
        ]
        if (flat[cursor]) goTo(flat[cursor])
      }
    } else if (e.key === 'Escape') {
      setOpen(false); setCursor(-1)
    }
  }

  const goTo = useCallback((path) => {
    setOpen(false); setQuery(''); setCursor(-1); setResults(null)
    navigate(path)
  }, [navigate])

  function handleInputChange(e) {
    setQuery(e.target.value)
    setCursor(-1)
    if (!e.target.value.trim()) { setOpen(false); setResults(null) }
  }

  function handleSubmit(e) {
    e.preventDefault()
    const q = query.trim()
    if (q) goTo(`/search?q=${encodeURIComponent(q)}`)
  }

  return (
    <header style={{
      height: 64, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 16,
      padding: '0 24px', background: '#ffffff', borderBottom: '1px solid #e5e7eb',
    }}>

      {/* Breadcrumb */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', flexShrink: 0 }}>
        <span style={{ fontSize: 13, color: '#9ca3af', fontFamily: 'Inter, sans-serif' }}>Dashboard</span>
        <ChevronRight size={13} color="#d1d5db" strokeWidth={2} />
        <span style={{ fontSize: 13, fontWeight: 600, color: '#111827', fontFamily: 'Inter, sans-serif' }}>{title}</span>
      </div>

      {/* Search bar */}
      <div ref={wrapRef} style={{ flex: 1, display: 'flex', justifyContent: 'center', position: 'relative' }}>
        <form onSubmit={handleSubmit} style={{ width: '100%', maxWidth: 480, position: 'relative' }}>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 8,
            width: '100%',
            background: open ? '#fff' : '#f9fafb',
            border: open ? '1px solid #93c5fd' : '1px solid #e5e7eb',
            borderRadius: open ? '12px 12px 0 0' : 999,
            padding: '7px 16px',
            boxShadow: open ? '0 0 0 3px rgba(37,99,235,0.08)' : 'none',
            transition: 'border-color 0.15s, border-radius 0.15s, box-shadow 0.15s',
          }}>
            <Search size={14} color={open ? '#2563eb' : '#9ca3af'} strokeWidth={2} style={{ flexShrink: 0, transition: 'color 0.15s' }} />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              onFocus={() => { if (results) setOpen(true) }}
              placeholder="Search violations, users, rules…"
              style={{
                flex: 1, border: 'none', background: 'transparent', outline: 'none',
                fontSize: 13, color: '#374151', fontFamily: 'Inter, sans-serif',
              }}
            />
            {query && (
              <button type="button" onClick={() => { setQuery(''); setOpen(false); setResults(null); inputRef.current?.focus() }}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9ca3af', padding: 2, display: 'flex', flexShrink: 0 }}>
                <X size={13} />
              </button>
            )}
          </div>

          {open && (
            <div style={{
              position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 200,
              background: '#fff', border: '1px solid #93c5fd', borderTop: 'none',
              borderRadius: '0 0 12px 12px',
              boxShadow: '0 8px 32px rgba(0,0,0,0.12)',
              maxHeight: 440, overflowY: 'auto', padding: '4px 6px 6px',
            }}>
              <SearchDropdown results={results} query={query} cursor={cursor} onNavigate={goTo} />
            </div>
          )}
        </form>
      </div>

      {/* Right actions */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
        <NotificationsPanel />
        <UserProfileDropdown />
      </div>
    </header>
  )
}
