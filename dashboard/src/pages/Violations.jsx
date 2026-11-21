import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { Download, Search, X, ChevronLeft, ChevronRight, Calendar, MoreHorizontal } from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { SortIcon, ColFilter } from '../components/TableUtils'
import api from '../lib/api'
import Badge from '../components/Badge'
import ViolationDetailModal from '../components/ViolationDetailModal'
import {
  LLM_DOMAINS, llmFromUrl, relativeTime, formatFull,
  SeverityDot, LLMIcon, TypeBadge, StatusBadge, getFriendlyKeyword,
} from '../lib/violationUtils'
import { LLM_COLORS, STAT_COLORS } from '../lib/colors'

// ── CSV export ────────────────────────────────────────────────────────────────

function exportCSV(rows) {
  const headers = ['id', 'keyword', 'action', 'status', 'rule_type', 'url', 'snippet', 'created_at']
  const lines = [headers.join(','), ...rows.map(r =>
    headers.map(h => `"${(r[h] || '').toString().replace(/"/g, '""')}"`).join(',')
  )]
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `hellm-violations-${Date.now()}.csv`
  a.click()
}

// ── Trend tooltip ──────────────────────────────────────────────────────────────

function TrendTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  return (
    <div style={{
      background: '#ffffff', border: '1px solid #e5e7eb',
      borderRadius: 8, padding: '8px 12px', fontSize: 12,
      boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
    }}>
      <p style={{ color: '#6b7280', marginBottom: 2 }}>{label}</p>
      <p style={{ color: '#111827', fontWeight: 600 }}>{payload[0].value} violations</p>
    </div>
  )
}

// ── Relative Time ─────────────────────────────────────────────────────────────

function RelativeTime({ dateStr }) {
  const [hovered, setHovered] = useState(false)
  return (
    <span onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      title={formatFull(dateStr)}
      style={{ cursor: 'default', color: 'var(--t5)', fontFamily: 'monospace', fontSize: 11, whiteSpace: 'nowrap' }}>
      {hovered ? formatFull(dateStr) : relativeTime(dateStr)}
    </span>
  )
}

// ── Date Input ────────────────────────────────────────────────────────────────

function DateInput({ value, onChange, placeholder }) {
  return (
    <div className="relative" style={{ minWidth: 135 }}>
      <div className="field-input flex items-center justify-between gap-2" style={{ paddingRight: '0.5rem', pointerEvents: 'none' }}>
        <span style={{ fontSize: 12, color: value ? 'var(--t1)' : 'var(--t5)' }}>
          {value ? new Date(value + 'T12:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : placeholder}
        </span>
        <Calendar size={13} style={{ color: 'var(--t4)', flexShrink: 0 }} />
      </div>
      <input type="date" value={value} onChange={onChange}
        style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer', width: '100%', height: '100%' }} />
    </div>
  )
}

// ── Pagination ────────────────────────────────────────────────────────────────

function Pagination({ page, totalPages, onPageChange }) {
  if (totalPages <= 1) return null
  const range = []
  if (totalPages <= 7) {
    for (let i = 0; i < totalPages; i++) range.push(i)
  } else {
    range.push(0)
    if (page > 2)              range.push('s')
    for (let i = Math.max(1, page - 1); i <= Math.min(totalPages - 2, page + 1); i++) range.push(i)
    if (page < totalPages - 3) range.push('e')
    range.push(totalPages - 1)
  }
  const base = { minWidth: 32, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: '0.375rem', fontSize: 12, fontFamily: 'monospace', cursor: 'pointer', transition: 'all 0.15s' }
  return (
    <div className="flex items-center gap-1">
      <button onClick={() => onPageChange(page - 1)} disabled={page === 0}
        className="flex items-center gap-0.5 px-2.5 disabled:opacity-30"
        style={{ ...base, border: '1px solid var(--border-input)', color: 'var(--t3)', background: 'var(--bg-input)' }}>
        <ChevronLeft size={12} /> Prev
      </button>
      {range.map((p, i) =>
        typeof p === 'string' ? (
          <span key={p + i} style={{ color: 'var(--t5)', padding: '0 4px', fontSize: 12 }}>…</span>
        ) : (
          <button key={p} onClick={() => onPageChange(p)}
            style={p === page
              ? { ...base, background: '#2563eb', color: 'white', border: '1px solid #2563eb' }
              : { ...base, border: '1px solid var(--border-input)', color: 'var(--t4)', background: 'var(--bg-input)' }}
            onMouseEnter={e => { if (p !== page) e.currentTarget.style.borderColor = 'var(--accent-border)' }}
            onMouseLeave={e => { if (p !== page) e.currentTarget.style.borderColor = 'var(--border-input)' }}>
            {p + 1}
          </button>
        )
      )}
      <button onClick={() => onPageChange(page + 1)} disabled={page >= totalPages - 1}
        className="flex items-center gap-0.5 px-2.5 disabled:opacity-30"
        style={{ ...base, border: '1px solid var(--border-input)', color: 'var(--t3)', background: 'var(--bg-input)' }}>
        Next <ChevronRight size={12} />
      </button>
    </div>
  )
}

// ── Row Menu ──────────────────────────────────────────────────────────────────

function RowMenu({ onView, onStatus, onExport }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    function handler(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])
  const items = [
    { label: 'View Details',    fn: () => onView() },
    { label: 'Mark Resolved',   fn: () => onStatus('resolved') },
    { label: 'Mark Dismissed',  fn: () => onStatus('dismissed') },
    { label: 'Reopen',          fn: () => onStatus('open') },
    { label: 'Export',          fn: () => onExport() },
  ]
  return (
    <div ref={ref} style={{ position: 'relative' }} onClick={e => e.stopPropagation()}>
      <button onClick={() => setOpen(v => !v)}
        style={{ padding: '3px 6px', background: 'none', border: '1px solid transparent', borderRadius: 6, cursor: 'pointer', color: 'var(--t5)' }}
        onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--border-input)'; e.currentTarget.style.color = 'var(--t2)' }}
        onMouseLeave={e => { e.currentTarget.style.borderColor = 'transparent'; e.currentTarget.style.color = 'var(--t5)' }}>
        <MoreHorizontal size={14} />
      </button>
      {open && (
        <div style={{ position: 'absolute', right: 0, top: '110%', zIndex: 200, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.4)', minWidth: 148, padding: 4 }}>
          {items.map(item => (
            <button key={item.label} onClick={() => { setOpen(false); item.fn() }}
              className="w-full text-left px-3 py-1.5 text-xs rounded-md block"
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--t2)' }}
              onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.06)'}
              onMouseLeave={e => e.currentTarget.style.background = 'none'}>
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Bulk Actions Bar ──────────────────────────────────────────────────────────

function BulkActionsBar({ count, onMarkStatus, onExport, onDelete, onClear }) {
  return (
    <div className="flex items-center gap-3 px-4 py-2 rounded-lg mb-3 text-sm flex-wrap"
      style={{ background: 'rgba(37,99,235,0.08)', border: '1px solid rgba(37,99,235,0.2)' }}>
      <span className="font-medium shrink-0" style={{ color: 'var(--accent)' }}>{count} selected</span>
      <div className="flex items-center gap-2 flex-wrap">
        <button onClick={() => onMarkStatus('resolved')} className="px-3 py-1 rounded text-xs font-medium"
          style={{ background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.25)', color: '#10b981', cursor: 'pointer' }}>
          Mark Resolved
        </button>
        <button onClick={() => onMarkStatus('dismissed')} className="px-3 py-1 rounded text-xs font-medium"
          style={{ background: 'rgba(100,116,139,0.1)', border: '1px solid rgba(100,116,139,0.25)', color: '#94a3b8', cursor: 'pointer' }}>
          Dismiss
        </button>
        <button onClick={onExport} className="px-3 py-1 rounded text-xs font-medium"
          style={{ border: '1px solid var(--border-input)', color: 'var(--t3)', background: 'none', cursor: 'pointer' }}>
          Export Selected
        </button>
        <button onClick={onDelete} className="px-3 py-1 rounded text-xs font-medium"
          style={{ border: '1px solid rgba(239,68,68,0.3)', color: '#ef4444', background: 'none', cursor: 'pointer' }}>
          Delete
        </button>
      </div>
      <button onClick={onClear} style={{ marginLeft: 'auto', color: 'var(--t4)', background: 'none', border: 'none', cursor: 'pointer' }}>
        <X size={14} />
      </button>
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

const QUICK_DATES = [
  { label: 'Today',    days: 0 },
  { label: '7 days',  days: 7 },
  { label: '30 days', days: 30 },
]

function localDateStr(d) {
  const y   = d.getFullYear()
  const m   = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function quickDateRange(days) {
  const now = new Date()
  if (days === 0) return { from: localDateStr(now), to: localDateStr(now) }
  const start = new Date(now); start.setDate(start.getDate() - days)
  return { from: localDateStr(start), to: localDateStr(now) }
}

export default function Violations() {
  const [stats,          setStats]          = useState({ total: 0, today: 0, critical: 0, warnings: 0 })
  const [chartStats,     setChartStats]     = useState(null)
  const [trendData,      setTrendData]      = useState([])
  const [rows,           setRows]           = useState([])
  const [total,          setTotal]          = useState(0)
  const [loading,        setLoading]        = useState(true)
  const [detail,         setDetail]         = useState(null)
  const [selected,       setSelected]       = useState(new Set())
  const [quickDate,      setQuickDate]      = useState('')

  // Filters
  const [search,          setSearch]          = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [actionFilt,      setActionFilt]      = useState('')
  const [llmFilt,         setLlmFilt]         = useState('')
  const [typeFilt,        setTypeFilt]        = useState('')
  const [statusFilt,      setStatusFilt]      = useState('')
  const [from,            setFrom]            = useState('')
  const [to,              setTo]              = useState('')

  // Sort
  const [sortCol, setSortCol] = useState('')
  const [sortDir, setSortDir] = useState('asc')

  // Pagination
  const [page,     setPage]     = useState(0)
  const [pageSize, setPageSize] = useState(20)
  const tableRef = useRef(null)

  const filtersActive = !!(search || actionFilt || llmFilt || typeFilt || statusFilt || from || to)

  function handlePageChange(newPage) {
    setPage(newPage)
    tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  useEffect(() => {
    const t = setTimeout(() => { setDebouncedSearch(search); setPage(0) }, 400)
    return () => clearTimeout(t)
  }, [search])

  function mkSet(setter) { return val => { setter(val); setPage(0) } }

  function clearFilters() {
    setSearch(''); setDebouncedSearch(''); setActionFilt(''); setLlmFilt('')
    setTypeFilt(''); setStatusFilt(''); setFrom(''); setTo(''); setQuickDate(''); setPage(0)
  }

  function applyQuickDate(q) {
    setQuickDate(q)
    if (!q) { setFrom(''); setTo(''); return }
    const r = quickDateRange(Number(q))
    setFrom(r.from); setTo(r.to); setPage(0)
  }

  // Stats + trend
  useEffect(() => {
    api.get('/violations/stats').then(r => setStats(r.data)).catch(console.error)
    api.get('/violations/chart-stats').then(r => setChartStats(r.data)).catch(console.error)

    // Build 14-day trend from raw violations
    const end   = new Date()
    const start = new Date(); start.setDate(start.getDate() - 13)
    const bucket = {}
    for (let i = 13; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i)
      bucket[localDateStr(d)] = 0
    }
    api.get('/violations', { params: { from: localDateStr(start), to: localDateStr(end), limit: 500 } })
      .then(r => {
        r.data.violations.forEach(v => {
          const day = v.created_at?.slice(0, 10)
          if (day && bucket[day] !== undefined) bucket[day]++
        })
        setTrendData(Object.entries(bucket).map(([date, count]) => ({
          date: new Date(date + 'T12:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' }),
          count,
        })))
      })
      .catch(console.error)
  }, [])

  // Violations
  const load = useCallback((quiet = false) => {
    if (quiet !== true) setLoading(true)
    const params = { limit: pageSize, offset: page * pageSize }
    if (actionFilt)      params.action    = actionFilt
    if (statusFilt)      params.status    = statusFilt
    if (llmFilt)         params.llm       = llmFilt.toLowerCase()
    if (typeFilt)        params.rule_type = typeFilt
    if (from)            params.from      = from
    if (to)              params.to        = to
    if (debouncedSearch) params.search    = debouncedSearch
    api.get('/violations', { params })
      .then(r => { setRows(r.data.violations); setTotal(r.data.total ?? 0) })
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [actionFilt, statusFilt, llmFilt, typeFilt, from, to, page, pageSize, debouncedSearch])

  useEffect(() => { load() }, [load])

  // New violations arrive while the page is open: refresh the visible page and
  // the totals every 15 seconds while the tab is visible, and on return to it.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible') return
      load(true)
      api.get('/violations/stats').then(r => setStats(r.data)).catch(() => {})
    }
    const timer = setInterval(refresh, 15000)
    document.addEventListener('visibilitychange', refresh)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [load])

  // Status update helpers
  async function updateStatus(id, newStatus) {
    await api.patch(`/violations/${id}/status`, { status: newStatus })
    setRows(rs => rs.map(r => r.id === id ? { ...r, status: newStatus } : r))
    if (detail?.id === id) setDetail(d => ({ ...d, status: newStatus }))
  }

  async function handleBulkStatus(newStatus) {
    const ids = [...selected]
    await api.patch('/violations/bulk-status', { ids, status: newStatus })
    setRows(rs => rs.map(r => selected.has(r.id) ? { ...r, status: newStatus } : r))
    setSelected(new Set())
  }

  async function handleBulkDelete() {
    if (!window.confirm(`Delete ${selected.size} violation${selected.size !== 1 ? 's' : ''}?`)) return
    const ids = [...selected]
    await api.delete('/violations', { data: { ids } })
    setRows(rs => rs.filter(r => !selected.has(r.id)))
    setTotal(t => t - ids.length)
    setSelected(new Set())
  }

  // Selection helpers
  function toggleRow(id) {
    setSelected(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  function toggleAll() {
    const pageIds = rows.map(r => r.id)
    const allSelected = pageIds.every(id => selected.has(id))
    setSelected(prev => {
      const next = new Set(prev)
      pageIds.forEach(id => allSelected ? next.delete(id) : next.add(id))
      return next
    })
  }

  function toggleSort(col) {
    if (sortCol === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortCol(col); setSortDir('asc') }
  }

  const sortedRows = useMemo(() => {
    if (!sortCol) return rows
    return [...rows].sort((a, b) => {
      let va = '', vb = ''
      if (sortCol === 'keyword') { va = getFriendlyKeyword(a.keyword); vb = getFriendlyKeyword(b.keyword) }
      else if (sortCol === 'llm') { va = llmFromUrl(a.url) || ''; vb = llmFromUrl(b.url) || '' }
      else if (sortCol === 'action') { va = a.action || ''; vb = b.action || '' }
      else if (sortCol === 'status') { va = a.status || ''; vb = b.status || '' }
      else if (sortCol === 'created_at') { va = a.created_at || ''; vb = b.created_at || '' }
      return sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va)
    })
  }, [rows, sortCol, sortDir])

  const start      = total === 0 ? 0 : page * pageSize + 1
  const end        = Math.min(page * pageSize + pageSize, total)
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const allPageSelected = rows.length > 0 && rows.every(r => selected.has(r.id))

  const severityMap = Object.fromEntries((chartStats?.bySeverity || []).map(d => [d.action, d.count]))
  const critical = severityMap['hard_block'] || 0
  const warnings = severityMap['warn']       || 0
  const logged   = (severityMap['silent_log'] || 0) + (severityMap['redact'] || 0)
  const topLlms  = chartStats?.topLlms || []

  return (
    <div className="p-6 animate-fade-in">

      {/* Header */}
      <div className="flex items-start justify-between mb-5">
        <div>
          <h1 className="text-lg font-semibold" style={{ color: 'var(--t1)' }}>Violations</h1>
          <div className="flex items-center gap-2 mt-1 text-sm" style={{ color: 'var(--t3)' }}>
            <span>{stats.total.toLocaleString()} total</span>
            <span style={{ color: 'var(--t5)' }}>·</span>
            <span>{stats.today} today</span>
            <span style={{ color: 'var(--t5)' }}>·</span>
            <span style={{ color: STAT_COLORS.critical, fontWeight: 500 }}>{stats.critical} critical</span>
            <span style={{ color: 'var(--t5)' }}>·</span>
            <span style={{ color: STAT_COLORS.warnings, fontWeight: 500 }}>{stats.warnings} warnings</span>
          </div>
        </div>
        <button onClick={() => exportCSV(rows)} className="btn btn-secondary">
          <Download size={13} /> Export CSV
        </button>
      </div>

      {/* ── Stat strip ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 12, marginBottom: 16 }}>
        {[
          { label: 'Critical',  value: critical, color: STAT_COLORS.critical, border: STAT_COLORS.critical },
          { label: 'Warnings',  value: warnings, color: STAT_COLORS.warnings, border: STAT_COLORS.warnings },
          { label: 'Logged',    value: logged,   color: STAT_COLORS.logged,   border: STAT_COLORS.logged   },
        ].map(card => (
          <div key={card.label} style={{
            background: '#ffffff', border: '1px solid #e5e7eb', borderRadius: 12,
            borderLeft: `4px solid ${card.border}`, padding: '16px 20px',
          }}>
            <p style={{ fontSize: 11, fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#6b7280', marginBottom: 6, fontFamily: 'Inter, sans-serif' }}>
              {card.label}
            </p>
            <p style={{ fontSize: 32, fontWeight: 700, color: card.color, lineHeight: 1, fontFamily: 'Inter, sans-serif' }}>
              {card.value}
            </p>
          </div>
        ))}
      </div>

      {/* ── Trend + By LLM ── */}
      <div style={{ display: 'flex', gap: 16, marginBottom: 24 }}>

        {/* Violation Trends */}
        <div className="card" style={{ flex: 2, padding: '16px 20px' }}>
          <p style={{ fontSize: 13, fontWeight: 600, color: '#111827', marginBottom: 12, fontFamily: 'Inter, sans-serif' }}>Violation Trends</p>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={trendData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#9ca3af', fontFamily: 'Inter, sans-serif' }} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#9ca3af', fontFamily: 'Inter, sans-serif' }} axisLine={false} tickLine={false} />
              <Tooltip content={<TrendTooltip />} />
              <Bar dataKey="count" fill="#16a34a" radius={[4, 4, 0, 0]} maxBarSize={32} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* By LLM */}
        <div className="card" style={{ flex: 1, padding: '16px 20px' }}>
          <p style={{ fontSize: 13, fontWeight: 600, color: '#111827', marginBottom: 12, fontFamily: 'Inter, sans-serif' }}>By LLM</p>
          {topLlms.length === 0
            ? <p style={{ fontSize: 12, color: '#9ca3af' }}>No data yet.</p>
            : topLlms.map((item, i) => (
              <div key={item.name} style={{
                display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0',
                borderBottom: i < topLlms.length - 1 ? '1px solid #f3f4f6' : 'none',
              }}>
                <span style={{ width: 7, height: 7, borderRadius: '50%', background: LLM_COLORS[item.name] || '#6b7280', flexShrink: 0 }} />
                <LLMIcon name={item.name} />
                <span style={{ fontSize: 13, color: '#374151', fontFamily: 'Inter, sans-serif', flex: 1 }}>{item.name}</span>
                <span style={{ fontSize: 12, color: '#9ca3af', fontFamily: 'JetBrains Mono, monospace' }}>{item.count}</span>
              </div>
            ))
          }
        </div>
      </div>

      {/* Table toolbar — search + date range only */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="relative flex-1" style={{ minWidth: 220, maxWidth: 360 }}>
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--t4)' }} />
          <input value={search} onChange={e => setSearch(e.target.value)}
            className="field-input with-icon w-full" placeholder="Search keywords, snippets…" />
        </div>

        <div className="flex items-center gap-1">
          {QUICK_DATES.map(q => (
            <button key={q.label}
              onClick={() => applyQuickDate(quickDate === String(q.days) ? '' : String(q.days))}
              className="px-2.5 py-1 rounded text-xs font-medium transition-all"
              style={{
                border: '1px solid var(--border-input)',
                background: quickDate === String(q.days) ? 'rgba(37,99,235,0.15)' : 'var(--bg-input)',
                color: quickDate === String(q.days) ? 'var(--accent)' : 'var(--t3)',
                borderColor: quickDate === String(q.days) ? 'rgba(37,99,235,0.4)' : 'var(--border-input)',
                cursor: 'pointer',
              }}>
              {q.label}
            </button>
          ))}
        </div>

        {!quickDate && (
          <div className="flex items-center gap-1">
            <DateInput value={from} onChange={e => { mkSet(setFrom)(e.target.value); setQuickDate('') }} placeholder="Start date" />
            <span className="text-xs" style={{ color: 'var(--t5)' }}>→</span>
            <DateInput value={to} onChange={e => { mkSet(setTo)(e.target.value); setQuickDate('') }} placeholder="End date" />
          </div>
        )}

        {filtersActive && (
          <button onClick={clearFilters}
            className="flex items-center gap-1 text-xs"
            style={{ color: 'var(--t4)', background: 'none', border: 'none', cursor: 'pointer' }}
            onMouseEnter={e => e.currentTarget.style.color = 'var(--t2)'}
            onMouseLeave={e => e.currentTarget.style.color = 'var(--t4)'}>
            <X size={11} /> Clear filters
          </button>
        )}

        <span className="text-xs font-mono ml-auto shrink-0" style={{ color: 'var(--t5)' }}>
          {total.toLocaleString()} result{total !== 1 ? 's' : ''}
        </span>
      </div>

      {/* Bulk actions bar */}
      {selected.size > 0 && (
        <BulkActionsBar
          count={selected.size}
          onMarkStatus={handleBulkStatus}
          onExport={() => exportCSV(rows.filter(r => selected.has(r.id)))}
          onDelete={handleBulkDelete}
          onClear={() => setSelected(new Set())}
        />
      )}

      {/* Table */}
      <div ref={tableRef} className="card overflow-hidden mt-2">
        <table className="w-full text-sm">
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border)' }}>
              <th className="pl-4 pr-2 py-3" style={{ width: 32 }}>
                <input type="checkbox" checked={allPageSelected} onChange={toggleAll} style={{ cursor: 'pointer' }} />
              </th>
              {/* severity dot */}
              <th style={{ width: 20 }} />
              {/* Keyword — sortable */}
              <th className="px-3 py-3 text-left text-[10px] uppercase tracking-widest font-medium"
                style={{ color: 'var(--t4)', cursor: 'pointer', userSelect: 'none' }}
                onClick={() => toggleSort('keyword')}>
                <span className="inline-flex items-center">
                  Keyword <SortIcon col="keyword" sortCol={sortCol} sortDir={sortDir} />
                </span>
              </th>
              {/* User */}
              <th className="px-3 py-3 text-left text-[10px] uppercase tracking-widest font-medium"
                style={{ color: 'var(--t4)' }}>User</th>
              {/* LLM — sortable + filterable */}
              <th className="px-3 py-3 text-left text-[10px] uppercase tracking-widest font-medium"
                style={{ color: 'var(--t4)', cursor: 'pointer', userSelect: 'none' }}
                onClick={() => toggleSort('llm')}>
                <span className="inline-flex items-center">
                  LLM <SortIcon col="llm" sortCol={sortCol} sortDir={sortDir} />
                  <ColFilter
                    value={llmFilt}
                    onChange={v => mkSet(setLlmFilt)(v)}
                    options={[{ value: '', label: 'All LLMs' }, ...Object.keys(LLM_DOMAINS).map(l => ({ value: l.toLowerCase(), label: l }))]}
                  />
                </span>
              </th>
              {/* Event Type — filterable */}
              <th className="px-3 py-3 text-left text-[10px] uppercase tracking-widest font-medium"
                style={{ color: 'var(--t4)', userSelect: 'none' }}>
                <span className="inline-flex items-center">
                  Event Type
                  <ColFilter
                    value={typeFilt}
                    onChange={v => mkSet(setTypeFilt)(v)}
                    options={[
                      { value: '', label: 'All Types' },
                      { value: 'keyword', label: 'Keyword' },
                      { value: 'pii',     label: 'PII' },
                      { value: 'file',    label: 'File' },
                      { value: 'code',    label: 'Code' },
                      { value: 'regex',   label: 'Regex' },
                    ]}
                  />
                </span>
              </th>
              {/* Action — sortable + filterable */}
              <th className="px-3 py-3 text-left text-[10px] uppercase tracking-widest font-medium"
                style={{ color: 'var(--t4)', cursor: 'pointer', userSelect: 'none' }}
                onClick={() => toggleSort('action')}>
                <span className="inline-flex items-center">
                  Action <SortIcon col="action" sortCol={sortCol} sortDir={sortDir} />
                  <ColFilter
                    value={actionFilt}
                    onChange={v => mkSet(setActionFilt)(v)}
                    options={[
                      { value: '', label: 'All Actions' },
                      { value: 'hard_block',  label: 'Hard Block' },
                      { value: 'warn',        label: 'Warn' },
                      { value: 'silent_log',  label: 'Silent Log' },
                      { value: 'redact',      label: 'Redact' },
                    ]}
                  />
                </span>
              </th>
              {/* Status — sortable + filterable */}
              <th className="px-3 py-3 text-left text-[10px] uppercase tracking-widest font-medium"
                style={{ color: 'var(--t4)', cursor: 'pointer', userSelect: 'none' }}
                onClick={() => toggleSort('status')}>
                <span className="inline-flex items-center">
                  Status <SortIcon col="status" sortCol={sortCol} sortDir={sortDir} />
                  <ColFilter
                    value={statusFilt}
                    onChange={v => mkSet(setStatusFilt)(v)}
                    options={[
                      { value: '', label: 'All Status' },
                      { value: 'open',      label: 'Open' },
                      { value: 'resolved',  label: 'Resolved' },
                      { value: 'dismissed', label: 'Dismissed' },
                    ]}
                  />
                </span>
              </th>
              {/* Snippet */}
              <th className="px-3 py-3 text-left text-[10px] uppercase tracking-widest font-medium"
                style={{ color: 'var(--t4)' }}>Snippet</th>
              {/* Time — sortable */}
              <th className="px-3 py-3 text-left text-[10px] uppercase tracking-widest font-medium"
                style={{ color: 'var(--t4)', cursor: 'pointer', userSelect: 'none' }}
                onClick={() => toggleSort('created_at')}>
                <span className="inline-flex items-center">
                  Time <SortIcon col="created_at" sortCol={sortCol} sortDir={sortDir} />
                </span>
              </th>
              <th style={{ width: 40 }} />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={11} className="px-4 py-10 text-center text-xs font-mono animate-pulse"
                style={{ color: 'var(--t5)' }}>Loading…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={11} className="px-4 py-10 text-center text-xs"
                style={{ color: 'var(--t5)' }}>No violations found.</td></tr>
            ) : sortedRows.map((v, i) => {
              const llmName   = llmFromUrl(v.url)
              const isChecked = selected.has(v.id)
              return (
                <tr key={v.id} onClick={() => setDetail(v)}
                  className="cursor-pointer"
                  style={{
                    borderBottom: '1px solid var(--border)',
                    backgroundColor: isChecked ? 'rgba(37,99,235,0.06)' : i % 2 !== 0 ? 'rgba(0,0,0,0.02)' : 'transparent',
                    transition: 'background-color 0.1s',
                  }}
                  onMouseEnter={e => { if (!isChecked) e.currentTarget.style.backgroundColor = 'rgba(37,99,235,0.04)' }}
                  onMouseLeave={e => { e.currentTarget.style.backgroundColor = isChecked ? 'rgba(37,99,235,0.06)' : i % 2 !== 0 ? 'rgba(0,0,0,0.02)' : 'transparent' }}>

                  {/* Checkbox */}
                  <td className="pl-4 pr-2 py-3" style={{ width: 32 }} onClick={e => { e.stopPropagation(); toggleRow(v.id) }}>
                    <input type="checkbox" checked={isChecked} onChange={() => toggleRow(v.id)} style={{ cursor: 'pointer' }} />
                  </td>

                  {/* Severity dot */}
                  <td className="px-3 py-3" style={{ width: 20 }}>
                    <SeverityDot action={v.action} />
                  </td>

                  {/* Keyword */}
                  <td className="px-3 py-3 font-mono text-xs font-medium" style={{ color: 'var(--t1)' }}>
                    {getFriendlyKeyword(v.keyword)}
                  </td>

                  {/* User */}
                  <td className="px-3 py-3">
                    {v.user_name ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <div style={{
                          width: 22, height: 22, borderRadius: '50%', flexShrink: 0,
                          background: '#2563eb', color: '#fff',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          fontSize: 8, fontWeight: 700, letterSpacing: '0.02em',
                        }}>
                          {v.user_name.trim().split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase()}
                        </div>
                        <span style={{ fontSize: 12, color: 'var(--t2)', whiteSpace: 'nowrap' }}>{v.user_name}</span>
                      </div>
                    ) : v.user_email ? (
                      <span style={{ fontSize: 11, color: 'var(--t3)', fontFamily: 'monospace' }}>{v.user_email}</span>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                        <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#9ca3af', flexShrink: 0 }} />
                        <span style={{ fontSize: 11, color: 'var(--t5)' }}>Anonymous</span>
                      </div>
                    )}
                  </td>

                  {/* LLM */}
                  <td className="px-3 py-3">
                    {llmName
                      ? <span className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--t3)' }}><LLMIcon name={llmName} />{llmName}</span>
                      : <span className="text-xs" style={{ color: 'var(--t5)' }}>—</span>
                    }
                  </td>

                  {/* Event Type */}
                  <td className="px-3 py-3">
                    <TypeBadge type={v.rule_type} />
                  </td>

                  {/* Action */}
                  <td className="px-3 py-3">
                    <Badge value={v.action} />
                  </td>

                  {/* Status */}
                  <td className="px-3 py-3" onClick={e => e.stopPropagation()}>
                    <StatusBadge status={v.status || 'open'}
                      onClick={() => {
                        const cycle = { open: 'resolved', resolved: 'dismissed', dismissed: 'open' }
                        updateStatus(v.id, cycle[v.status || 'open'])
                      }}
                    />
                  </td>

                  {/* Snippet */}
                  <td className="px-3 py-3 text-[11px] max-w-[180px] truncate" style={{ color: 'var(--t3)' }}>
                    {v.snippet ? (v.snippet.length > 50 ? v.snippet.slice(0, 50) + '…' : v.snippet) : '—'}
                  </td>

                  {/* Time */}
                  <td className="px-3 py-3">
                    <RelativeTime dateStr={v.created_at} />
                  </td>

                  {/* Row menu */}
                  <td className="px-3 py-3" style={{ width: 40 }}>
                    <RowMenu
                      onView={() => setDetail(v)}
                      onStatus={s => updateStatus(v.id, s)}
                      onExport={() => exportCSV([v])}
                    />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>

        {/* Pagination footer */}
        {total > 0 && (
          <div className="flex items-center justify-between px-4 py-3 flex-wrap gap-3"
            style={{ borderTop: '1px solid var(--border)' }}>
            <div className="flex items-center gap-3">
              <span className="text-xs" style={{ color: 'var(--t5)' }}>
                Showing {start}–{end} of {total.toLocaleString()} records
              </span>
              <select value={pageSize} onChange={e => { setPageSize(Number(e.target.value)); setPage(0) }}
                className="rounded-md px-2 py-1 text-xs outline-none"
                style={{ background: 'var(--bg-input)', border: '1px solid var(--border-input)', color: 'var(--t3)' }}>
                {[20, 50, 100].map(n => <option key={n} value={n}>{n} / page</option>)}
              </select>
            </div>
            <Pagination page={page} totalPages={totalPages} onPageChange={handlePageChange} />
          </div>
        )}
      </div>

      {detail && (
        <ViolationDetailModal
          v={detail}
          onClose={() => setDetail(null)}
          onStatusChange={s => updateStatus(detail.id, s)}
        />
      )}
    </div>
  )
}
