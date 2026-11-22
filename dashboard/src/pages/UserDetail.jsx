import { useState, useEffect, useMemo, useCallback } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import {
  ArrowLeft, Pencil, UserX, Search, X, KeyRound,
  ChevronLeft, ChevronRight, Calendar,
} from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import api from '../lib/api'
import Badge from '../components/Badge'
import Modal from '../components/Modal'
import Dialog from '../components/ui/Dialog'
import Button from '../components/ui/Button'
import CredentialsDialog from '../components/users/CredentialsDialog'
import { canResetPassword } from '../components/users/userModel'
import { Toast } from '../components/Controls'
import { useAuth } from '../lib/auth'
import { SortIcon } from '../components/TableUtils'
import {
  llmFromUrl, relativeTime, formatFull,
  SeverityDot, LLMIcon, TypeBadge, StatusBadge, getFriendlyKeyword,
} from '../lib/violationUtils'
import { LLM_COLORS } from '../lib/colors'

// ── Constants ──────────────────────────────────────────────────────────────────

const ROLE_META = {
  owner:    { label: 'Owner',    bg: 'rgba(168,85,247,0.1)',  color: '#a855f7', border: 'rgba(168,85,247,0.25)',  avatar: '#a855f7' },
  admin:    { label: 'Admin',    bg: 'rgba(22,163,74,0.1)',   color: '#16a34a', border: 'rgba(22,163,74,0.25)',   avatar: '#16a34a' },
  manager:  { label: 'Manager', bg: 'rgba(37,99,235,0.1)',   color: '#2563eb', border: 'rgba(37,99,235,0.25)',   avatar: '#2563eb' },
  employee: { label: 'Employee',bg: 'rgba(107,114,128,0.1)', color: '#6b7280', border: 'rgba(107,114,128,0.25)', avatar: '#6b7280' },
}

const STATUS_META = {
  active:   { color: '#16a34a', label: 'Active'   },
  inactive: { color: '#6b7280', label: 'Inactive' },
}

const PAGE_SIZE = 20

// ── Helpers ────────────────────────────────────────────────────────────────────

function initials(name) {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/)
  if (parts.length === 1) return parts[0][0].toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

function joinedDate(ts) {
  if (!ts) return '—'
  return new Date(ts).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

function startOfWeek() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - d.getDay())
  return d
}

// ── Reset password ────────────────────────────────────────────────────────────
// Issues a new temporary password (POST /users/:id/reset-password). Emailed
// when possible; otherwise handed back once and shown to the admin.
function ResetPasswordDialog({ user, onClose, onDone }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  async function go() {
    setBusy(true); setError(null)
    try {
      const { data } = await api.post(`/users/${user.id}/reset-password`)
      onDone(data)
    } catch (e) {
      setError(e.response?.data?.error || 'Could not reset the password.')
      setBusy(false)
    }
  }
  return (
    <Dialog title={`Reset password for ${user.email}`} width={480} onClose={onClose}
      helper="They get a new temporary password and must choose their own at next sign-in."
      footer={<><span /><div style={{ display: 'flex', gap: 8 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={go} disabled={busy}>{busy ? 'Resetting…' : 'Reset password'}</Button>
      </div></>}>
      <p style={{ margin: 0, fontSize: 14, color: 'var(--ds-text-2)' }}>
        Their current password stops working immediately. It is emailed to them when email is available; otherwise you will see it once to share privately.
      </p>
      {error && <p className="ds-error" role="alert" style={{ marginTop: 12 }}>{error}</p>}
    </Dialog>
  )
}

// ── Edit User Modal ────────────────────────────────────────────────────────────

function EditUserModal({ user, onSave, onClose }) {
  const [name,   setName]   = useState(user?.name   ?? '')
  const [role,   setRole]   = useState(user?.role   ?? 'employee')
  const [status, setStatus] = useState(user?.status ?? 'active')
  const [saving, setSaving] = useState(false)
  const [error,  setError]  = useState('')

  async function handleSave() {
    setSaving(true); setError('')
    try {
      await api.patch(`/users/${user.id}`, { name: name.trim() || null, role, status })
      onSave()
    } catch (err) {
      setError(err.response?.data?.error ?? 'Failed to save')
    } finally { setSaving(false) }
  }

  return (
    <Modal title="Edit User" onClose={onClose}>
      <div className="space-y-4">
        {error && (
          <p className="text-xs px-3 py-2 rounded-lg"
            style={{ background: 'rgba(239,68,68,0.08)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.2)' }}>
            {error}
          </p>
        )}
        <div>
          <label className="field-label">Full Name <span style={{ color: 'var(--t5)', fontWeight: 400 }}>(optional)</span></label>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Alice Johnson" className="field-input" />
        </div>
        <div>
          <label className="field-label">Email</label>
          <input value={user.email} disabled className="field-input" style={{ opacity: 0.5, cursor: 'not-allowed' }} />
        </div>
        <div>
          <label className="field-label">Role</label>
          <div className="flex gap-1 p-1 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-input)', width: 'fit-content' }}>
            {Object.entries(ROLE_META).filter(([r]) => r !== 'owner').map(([r, meta]) => (
              <button key={r} type="button" onClick={() => setRole(r)}
                className="px-3 py-1 rounded-md text-xs font-medium transition-all"
                style={role === r ? { background: meta.avatar, color: '#fff' } : { background: 'transparent', color: 'var(--t3)' }}>
                {meta.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="field-label">Status</label>
          <div className="flex gap-1 p-1 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-input)', width: 'fit-content' }}>
            {Object.entries(STATUS_META).map(([val, meta]) => (
              <button key={val} type="button" onClick={() => setStatus(val)}
                className="px-3 py-1 rounded-md text-xs font-medium transition-all"
                style={status === val ? { background: meta.color, color: '#fff' } : { background: 'transparent', color: 'var(--t3)' }}>
                {meta.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex gap-2 pt-1">
          <button type="button" onClick={onClose} className="modal-btn-cancel">Cancel</button>
          <button type="button" onClick={handleSave} disabled={saving} className="modal-btn-save">
            {saving && <span className="btn-spinner" />}
            {saving ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

// ── Suspend Confirm Modal ──────────────────────────────────────────────────────

function SuspendModal({ user, onConfirm, onClose }) {
  const [suspending, setSuspending] = useState(false)

  async function handleConfirm() {
    setSuspending(true)
    try {
      await api.patch(`/users/${user.id}`, { status: 'inactive' })
      onConfirm()
    } catch { /* silent */ } finally { setSuspending(false) }
  }

  return (
    <Modal title="Suspend User" onClose={onClose}>
      <div className="space-y-4">
        <p style={{ fontSize: 14, color: 'var(--t2)', lineHeight: 1.6 }}>
          Suspend <strong>{user.name || user.email}</strong>? Their account will be marked inactive and they will no longer appear in active user counts.
        </p>
        <div className="flex gap-2 pt-1">
          <button type="button" onClick={onClose} className="modal-btn-cancel">Cancel</button>
          <button type="button" onClick={handleConfirm} disabled={suspending}
            className="modal-btn-save" style={{ background: '#ef4444', borderColor: '#ef4444' }}>
            {suspending && <span className="btn-spinner" />}
            {suspending ? 'Suspending…' : 'Suspend User'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

// ── Pagination ─────────────────────────────────────────────────────────────────

function Pagination({ page, totalPages, onPageChange }) {
  if (totalPages <= 1) return null
  const range = []
  if (totalPages <= 7) {
    for (let i = 0; i < totalPages; i++) range.push(i)
  } else {
    range.push(0)
    if (page > 2) range.push('s')
    for (let i = Math.max(1, page - 1); i <= Math.min(totalPages - 2, page + 1); i++) range.push(i)
    if (page < totalPages - 3) range.push('e')
    range.push(totalPages - 1)
  }
  const base = { minWidth: 32, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 6, fontSize: 12, fontFamily: 'monospace', cursor: 'pointer', transition: 'all 0.15s' }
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
              ? { ...base, background: '#2563eb', color: '#fff', border: '1px solid #2563eb' }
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

// ── Violations Tab ─────────────────────────────────────────────────────────────

function ViolationsTab({ violations, loading }) {
  const [search,     setSearch]     = useState('')
  const [actionFilt, setActionFilt] = useState('')
  const [llmFilt,    setLlmFilt]    = useState('')
  const [from,       setFrom]       = useState('')
  const [to,         setTo]         = useState('')
  const [sortCol,    setSortCol]    = useState('created_at')
  const [sortDir,    setSortDir]    = useState('desc')
  const [page,       setPage]       = useState(0)

  function toggleSort(col) {
    if (sortCol === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortCol(col); setSortDir('asc') }
    setPage(0)
  }

  const filtered = useMemo(() => {
    const q = search.toLowerCase()
    let rows = violations.filter(v => {
      if (q && !getFriendlyKeyword(v.keyword).toLowerCase().includes(q) && !v.snippet?.toLowerCase().includes(q)) return false
      if (actionFilt && v.action !== actionFilt) return false
      if (llmFilt) {
        const name = llmFromUrl(v.url || '')
        if (!name || name.toLowerCase() !== llmFilt) return false
      }
      if (from && new Date(v.created_at) < new Date(from + 'T00:00:00')) return false
      if (to   && new Date(v.created_at) > new Date(to   + 'T23:59:59')) return false
      return true
    })
    if (sortCol) {
      rows = [...rows].sort((a, b) => {
        let va = '', vb = ''
        if (sortCol === 'keyword')    { va = getFriendlyKeyword(a.keyword); vb = getFriendlyKeyword(b.keyword) }
        if (sortCol === 'action')     { va = a.action || ''; vb = b.action || '' }
        if (sortCol === 'created_at') { va = a.created_at || ''; vb = b.created_at || '' }
        return sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va)
      })
    }
    return rows
  }, [violations, search, actionFilt, llmFilt, from, to, sortCol, sortDir])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const pageRows   = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  const hasFilters = search || actionFilt || llmFilt || from || to
  function clearAll() { setSearch(''); setActionFilt(''); setLlmFilt(''); setFrom(''); setTo(''); setPage(0) }

  const thClass = 'px-4 py-3 text-left text-[10px] uppercase tracking-widest font-medium'
  const thStyle = { color: 'var(--t4)', userSelect: 'none' }
  const thSort  = { ...thStyle, cursor: 'pointer' }

  return (
    <div>
      {/* Filter bar */}
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <div className="relative" style={{ minWidth: 220 }}>
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--t4)' }} />
          <input value={search} onChange={e => { setSearch(e.target.value); setPage(0) }}
            className="field-input with-icon w-full" placeholder="Search keyword, snippet…" />
        </div>

        {/* Action filter */}
        <select value={actionFilt} onChange={e => { setActionFilt(e.target.value); setPage(0) }}
          className="field-input" style={{ fontSize: 12, width: 'auto', minWidth: 130 }}>
          <option value="">All Actions</option>
          <option value="hard_block">Hard Block</option>
          <option value="warn">Warn</option>
          <option value="silent_log">Silent Log</option>
          <option value="redact">Redact</option>
        </select>

        {/* LLM filter */}
        <select value={llmFilt} onChange={e => { setLlmFilt(e.target.value); setPage(0) }}
          className="field-input" style={{ fontSize: 12, width: 'auto', minWidth: 130 }}>
          <option value="">All LLMs</option>
          {['Claude','ChatGPT','Gemini','Copilot','DeepSeek','Perplexity'].map(l => (
            <option key={l} value={l.toLowerCase()}>{l}</option>
          ))}
        </select>

        {/* Date range */}
        <div className="relative" style={{ minWidth: 130 }}>
          <div className="field-input flex items-center justify-between gap-2" style={{ paddingRight: '0.5rem', pointerEvents: 'none' }}>
            <span style={{ fontSize: 12, color: from ? 'var(--t1)' : 'var(--t5)' }}>
              {from ? new Date(from + 'T12:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : 'From date'}
            </span>
            <Calendar size={13} style={{ color: 'var(--t4)', flexShrink: 0 }} />
          </div>
          <input type="date" value={from} onChange={e => { setFrom(e.target.value); setPage(0) }}
            style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer', width: '100%', height: '100%' }} />
        </div>
        <div className="relative" style={{ minWidth: 130 }}>
          <div className="field-input flex items-center justify-between gap-2" style={{ paddingRight: '0.5rem', pointerEvents: 'none' }}>
            <span style={{ fontSize: 12, color: to ? 'var(--t1)' : 'var(--t5)' }}>
              {to ? new Date(to + 'T12:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : 'To date'}
            </span>
            <Calendar size={13} style={{ color: 'var(--t4)', flexShrink: 0 }} />
          </div>
          <input type="date" value={to} onChange={e => { setTo(e.target.value); setPage(0) }}
            style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer', width: '100%', height: '100%' }} />
        </div>

        {hasFilters && (
          <button onClick={clearAll}
            style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border-input)', background: 'none', color: 'var(--t4)', cursor: 'pointer', fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}>
            <X size={11} /> Clear
          </button>
        )}

        <span className="text-xs font-mono ml-auto shrink-0" style={{ color: 'var(--t5)' }}>
          {filtered.length} violation{filtered.length !== 1 ? 's' : ''}
        </span>
      </div>

      {/* Table */}
      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border)' }}>
              <th style={{ width: 20 }} />
              <th className={thClass} style={thSort} onClick={() => toggleSort('keyword')}>
                <span className="inline-flex items-center">
                  Keyword <SortIcon col="keyword" sortCol={sortCol} sortDir={sortDir} />
                </span>
              </th>
              <th className={thClass} style={thStyle}>LLM</th>
              <th className={thClass} style={thStyle}>Event Type</th>
              <th className={thClass} style={thSort} onClick={() => toggleSort('action')}>
                <span className="inline-flex items-center">
                  Action <SortIcon col="action" sortCol={sortCol} sortDir={sortDir} />
                </span>
              </th>
              <th className={thClass} style={thStyle}>Status</th>
              <th className={thClass} style={thStyle}>Snippet</th>
              <th className={thClass} style={thSort} onClick={() => toggleSort('created_at')}>
                <span className="inline-flex items-center">
                  Time <SortIcon col="created_at" sortCol={sortCol} sortDir={sortDir} />
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={8} style={{ padding: 48, textAlign: 'center', color: 'var(--t4)', fontSize: 13 }}>Loading…</td></tr>
            ) : pageRows.length === 0 ? (
              <tr><td colSpan={8} style={{ padding: 48, textAlign: 'center', color: 'var(--t5)', fontSize: 13 }}>No violations found.</td></tr>
            ) : pageRows.map((v, i) => {
              const llmName = llmFromUrl(v.url || '')
              return (
                <tr key={v.id}
                  style={{
                    borderBottom: i < pageRows.length - 1 ? '1px solid var(--border)' : 'none',
                    transition: 'background 0.1s',
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-hover)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>

                  <td className="px-3 py-3" style={{ width: 20 }}>
                    <SeverityDot action={v.action} />
                  </td>

                  <td className="px-4 py-3 font-mono text-xs font-medium" style={{ color: 'var(--t1)' }}>
                    {getFriendlyKeyword(v.keyword)}
                  </td>

                  <td className="px-4 py-3">
                    {llmName
                      ? <span className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--t3)' }}><LLMIcon name={llmName} />{llmName}</span>
                      : <span style={{ fontSize: 11, color: 'var(--t5)' }}>—</span>}
                  </td>

                  <td className="px-4 py-3">
                    <TypeBadge type={v.rule_type || 'keyword'} />
                  </td>

                  <td className="px-4 py-3">
                    <Badge value={v.action} />
                  </td>

                  <td className="px-4 py-3">
                    <StatusBadge status={v.status || 'open'} />
                  </td>

                  <td className="px-4 py-3 text-[11px] max-w-[180px] truncate" style={{ color: 'var(--t3)' }}>
                    {v.snippet ? (v.snippet.length > 50 ? v.snippet.slice(0, 50) + '…' : v.snippet) : '—'}
                  </td>

                  <td className="px-4 py-3">
                    <span style={{ fontSize: 11, color: 'var(--t5)', fontFamily: 'monospace', whiteSpace: 'nowrap' }}
                      title={v.created_at ? formatFull(v.created_at) : ''}>
                      {v.created_at ? relativeTime(v.created_at) : '—'}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between mt-4">
        <p style={{ fontSize: 12, color: 'var(--t4)' }}>
          {filtered.length > 0
            ? `Showing ${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, filtered.length)} of ${filtered.length}`
            : 'No results'}
        </p>
        <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
      </div>
    </div>
  )
}

// ── Overview Tab ───────────────────────────────────────────────────────────────

function OverviewTab({ violations }) {
  // Bar chart — violations by day, last 30 days
  const chartData = useMemo(() => {
    const days = []
    for (let i = 29; i >= 0; i--) {
      const d = new Date()
      d.setHours(0, 0, 0, 0)
      d.setDate(d.getDate() - i)
      days.push({
        label: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
        date:  d.toISOString().slice(0, 10),
        count: 0,
      })
    }
    violations.forEach(v => {
      const ds = v.created_at?.slice(0, 10)
      const slot = days.find(d => d.date === ds)
      if (slot) slot.count++
    })
    return days
  }, [violations])

  // Top keywords
  const topKeywords = useMemo(() => {
    const counts = {}
    violations.forEach(v => {
      const k = getFriendlyKeyword(v.keyword)
      counts[k] = (counts[k] || 0) + 1
    })
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([label, count]) => ({ label, count }))
  }, [violations])

  const maxKw = topKeywords[0]?.count || 1

  // LLM breakdown
  const llmBreakdown = useMemo(() => {
    const counts = {}
    violations.forEach(v => {
      const name = llmFromUrl(v.url || '') || 'Unknown'
      counts[name] = (counts[name] || 0) + 1
    })
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }))
  }, [violations])

  // Recent activity — last 10 violations
  const recent = useMemo(() =>
    [...violations]
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, 10),
    [violations]
  )

  if (violations.length === 0) {
    return (
      <div style={{ padding: 48, textAlign: 'center', color: 'var(--t5)', fontSize: 13 }}>
        No violation history yet.
      </div>
    )
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>

      {/* Left column */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

        {/* 30-day chart */}
        <div className="card" style={{ padding: '16px 20px' }}>
          <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--t1)', marginBottom: 16 }}>
            Violations — Last 30 Days
          </p>
          <ResponsiveContainer width="100%" height={160}>
            <BarChart data={chartData} margin={{ top: 4, right: 8, bottom: 0, left: -20 }}
              barCategoryGap="30%">
              <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#9ca3af' }} interval={4} tickLine={false} axisLine={false} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#9ca3af' }} tickLine={false} axisLine={false} />
              <Tooltip
                content={({ active, payload, label }) => {
                  if (!active || !payload?.length) return null
                  return (
                    <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: '7px 12px', fontSize: 12, boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }}>
                      <p style={{ color: '#6b7280', marginBottom: 2 }}>{label}</p>
                      <p style={{ color: '#111827', fontWeight: 600 }}>{payload[0].value} violations</p>
                    </div>
                  )
                }}
              />
              <Bar dataKey="count" fill="#16a34a" radius={[3, 3, 0, 0]} maxBarSize={20} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Top keywords */}
        <div className="card" style={{ padding: '16px 20px' }}>
          <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--t1)', marginBottom: 14 }}>
            Top Triggered Keywords
          </p>
          {topKeywords.length === 0
            ? <p style={{ fontSize: 12, color: 'var(--t5)' }}>No data yet.</p>
            : topKeywords.map(({ label, count }) => (
              <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                <span style={{ width: 100, fontSize: 12, color: 'var(--t2)', fontWeight: 500, flexShrink: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {label}
                </span>
                <div style={{ flex: 1, height: 6, background: 'var(--bg-input)', borderRadius: 3, overflow: 'hidden' }}>
                  <div style={{ width: `${(count / maxKw) * 100}%`, height: '100%', background: '#16a34a', borderRadius: 3, transition: 'width 0.4s' }} />
                </div>
                <span style={{ fontSize: 11, color: 'var(--t4)', fontFamily: 'monospace', minWidth: 20, textAlign: 'right' }}>{count}</span>
              </div>
            ))
          }
        </div>
      </div>

      {/* Right column */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

        {/* LLM breakdown */}
        <div className="card" style={{ padding: '16px 20px' }}>
          <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--t1)', marginBottom: 14 }}>
            LLM Usage
          </p>
          {llmBreakdown.length === 0
            ? <p style={{ fontSize: 12, color: 'var(--t5)' }}>No data yet.</p>
            : llmBreakdown.map(({ name, count }) => (
              <div key={name} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 0', borderBottom: '1px solid var(--border)' }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: LLM_COLORS[name] || '#9ca3af', flexShrink: 0 }} />
                <LLMIcon name={name} />
                <span style={{ fontSize: 13, color: 'var(--t2)', flex: 1 }}>{name}</span>
                <span style={{ fontSize: 12, color: 'var(--t4)', fontFamily: 'monospace' }}>{count}</span>
              </div>
            ))
          }
        </div>

        {/* Recent activity */}
        <div className="card" style={{ padding: '16px 20px' }}>
          <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--t1)', marginBottom: 14 }}>
            Recent Activity
          </p>
          {recent.length === 0
            ? <p style={{ fontSize: 12, color: 'var(--t5)' }}>No recent activity.</p>
            : recent.map(v => {
              const llm = llmFromUrl(v.url || '')
              return (
                <div key={v.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '7px 0', borderBottom: '1px solid var(--border)' }}>
                  <div style={{ paddingTop: 4, flexShrink: 0 }}>
                    <SeverityDot action={v.action} size={7} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ fontSize: 12, color: 'var(--t2)', lineHeight: 1.4 }}>
                      Typed <span style={{ fontWeight: 600, color: 'var(--t1)' }}>"{getFriendlyKeyword(v.keyword)}"</span>
                      {llm ? <> on <span style={{ color: 'var(--t1)' }}>{llm}</span></> : ''}
                    </p>
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--t5)', fontFamily: 'monospace', flexShrink: 0, paddingTop: 2 }}>
                    {v.created_at ? relativeTime(v.created_at) : '—'}
                  </span>
                </div>
              )
            })
          }
        </div>
      </div>
    </div>
  )
}

// ── Page ───────────────────────────────────────────────────────────────────────

export default function UserDetail() {
  const { id }   = useParams()
  const navigate = useNavigate()

  const [user,       setUser]       = useState(null)
  const [violations, setViolations] = useState([])
  const [loadingUser, setLoadingUser] = useState(true)
  const [loadingVio,  setLoadingVio]  = useState(true)
  const [error,       setError]       = useState('')

  const [tab,         setTab]         = useState('violations')
  const [editOpen,    setEditOpen]    = useState(false)
  const [suspendOpen, setSuspendOpen] = useState(false)
  const [resetOpen,   setResetOpen]   = useState(false)
  const [credentials, setCredentials] = useState(null)
  const [toast,       setToast]       = useState(null)
  const { user: me } = useAuth()

  // ── Fetch ─────────────────────────────────────────────────────────────────────
  const fetchUser = useCallback(async () => {
    try {
      const { data } = await api.get(`/users/${id}`)
      setUser(data.user)
    } catch (err) {
      setError(err.response?.data?.error ?? 'Failed to load user')
    } finally { setLoadingUser(false) }
  }, [id])

  const fetchViolations = useCallback(async () => {
    try {
      const { data } = await api.get(`/users/${id}/violations?limit=200&page=1`)
      setViolations(data.violations || [])
    } catch { /* silent */ } finally { setLoadingVio(false) }
  }, [id])

  useEffect(() => { fetchUser(); fetchViolations() }, [fetchUser, fetchViolations])

  // ── Derived stats ─────────────────────────────────────────────────────────────
  const critical  = violations.filter(v => v.action === 'hard_block').length
  const thisWeek  = violations.filter(v => new Date(v.created_at) >= startOfWeek()).length
  const lastVio   = violations.length
    ? violations.reduce((a, b) => new Date(a.created_at) > new Date(b.created_at) ? a : b).created_at
    : null

  // ── Loading / error states ────────────────────────────────────────────────────
  if (loadingUser) {
    return (
      <div className="p-6 animate-fade-in" style={{ color: 'var(--t4)', fontSize: 14 }}>Loading…</div>
    )
  }

  if (error || !user) {
    return (
      <div className="p-6 animate-fade-in">
        <button onClick={() => navigate('/users')}
          className="flex items-center gap-1.5 mb-4 text-sm"
          style={{ color: 'var(--t3)', background: 'none', border: 'none', cursor: 'pointer' }}>
          <ArrowLeft size={14} /> Back to Users
        </button>
        <p style={{ color: '#ef4444', fontSize: 14 }}>{error || 'User not found'}</p>
      </div>
    )
  }

  const roleMeta   = ROLE_META[user.role] ?? ROLE_META.employee
  const statusMeta = STATUS_META[user.status] ?? STATUS_META.inactive
  const displayName = user.name || user.email

  return (
    <div className="p-6 animate-fade-in">

      {/* ── Top nav row ── */}
      <div className="flex items-start justify-between mb-6">
        <div>
          {/* Back */}
          <button onClick={() => navigate('/users')}
            className="flex items-center gap-1.5 mb-2 text-sm font-medium transition-colors"
            style={{ color: 'var(--t3)', background: 'none', border: 'none', cursor: 'pointer' }}
            onMouseEnter={e => e.currentTarget.style.color = 'var(--t1)'}
            onMouseLeave={e => e.currentTarget.style.color = 'var(--t3)'}>
            <ArrowLeft size={14} /> Back to Users
          </button>
          {/* Breadcrumb */}
          <div className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--t4)' }}>
            <Link to="/dashboard" style={{ color: 'var(--t4)', textDecoration: 'none' }}
              onMouseEnter={e => e.currentTarget.style.color = 'var(--accent)'}
              onMouseLeave={e => e.currentTarget.style.color = 'var(--t4)'}>Dashboard</Link>
            <span>/</span>
            <Link to="/users" style={{ color: 'var(--t4)', textDecoration: 'none' }}
              onMouseEnter={e => e.currentTarget.style.color = 'var(--accent)'}
              onMouseLeave={e => e.currentTarget.style.color = 'var(--t4)'}>Users</Link>
            <span>/</span>
            <span style={{ color: 'var(--t2)', fontWeight: 500 }}>{displayName}</span>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2">
          <button onClick={() => setEditOpen(true)}
            className="flex items-center gap-1.5"
            style={{ padding: '7px 14px', borderRadius: 8, fontSize: 13, fontWeight: 500, border: '1px solid var(--border-input)', background: 'transparent', color: 'var(--t2)', cursor: 'pointer' }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--accent-border)'; e.currentTarget.style.color = 'var(--accent)' }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border-input)'; e.currentTarget.style.color = 'var(--t2)' }}>
            <Pencil size={13} /> Edit User
          </button>
          {canResetPassword(user, me?.id) && (
            <button onClick={() => setResetOpen(true)}
              className="flex items-center gap-1.5"
              style={{ padding: '7px 14px', borderRadius: 8, fontSize: 13, fontWeight: 500, border: '1px solid var(--border-input)', background: 'transparent', color: 'var(--t2)', cursor: 'pointer' }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--accent-border)'; e.currentTarget.style.color = 'var(--accent)' }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border-input)'; e.currentTarget.style.color = 'var(--t2)' }}>
              <KeyRound size={13} /> Reset password
            </button>
          )}
          {user.status !== 'inactive' && (
            <button onClick={() => setSuspendOpen(true)}
              className="flex items-center gap-1.5"
              style={{ padding: '7px 14px', borderRadius: 8, fontSize: 13, fontWeight: 500, border: '1px solid rgba(239,68,68,0.3)', background: 'transparent', color: '#ef4444', cursor: 'pointer' }}
              onMouseEnter={e => { e.currentTarget.style.background = 'rgba(239,68,68,0.06)' }}
              onMouseLeave={e => { e.currentTarget.style.background = 'transparent' }}>
              <UserX size={13} /> Suspend
            </button>
          )}
        </div>
      </div>

      {/* ── Profile card ── */}
      <div className="card mb-6" style={{ padding: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 24, flexWrap: 'wrap' }}>

          {/* Identity */}
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16 }}>
            {/* Avatar */}
            <div style={{
              width: 56, height: 56, borderRadius: '50%', flexShrink: 0,
              background: roleMeta.avatar, color: '#fff',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 20, fontWeight: 700, letterSpacing: '0.02em',
            }}>
              {initials(user.name || user.email)}
            </div>
            {/* Info */}
            <div>
              <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--t1)', lineHeight: 1.2, marginBottom: 3 }}>
                {user.name || <span style={{ color: 'var(--t3)' }}>No name</span>}
              </h1>
              <p style={{ fontSize: 14, color: 'var(--t3)', marginBottom: 10 }}>{user.email}</p>
              {/* Badges row */}
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                {/* Role badge */}
                <span style={{
                  fontSize: 10, fontWeight: 600, padding: '2px 8px', borderRadius: 99,
                  background: roleMeta.bg, color: roleMeta.color, border: `1px solid ${roleMeta.border}`,
                  textTransform: 'uppercase', letterSpacing: '0.05em', whiteSpace: 'nowrap',
                }}>
                  {roleMeta.label}
                </span>
                {/* Group pills */}
                {(user.groups ?? []).map(g => (
                  <span key={g.id ?? g.name} style={{
                    fontSize: 10, fontWeight: 600, padding: '2px 7px', borderRadius: 99,
                    background: (g.color ?? '#6b7280') + '22',
                    color: g.color ?? '#6b7280',
                    border: `1px solid ${(g.color ?? '#6b7280')}44`,
                    whiteSpace: 'nowrap',
                  }}>
                    {g.name ?? g}
                  </span>
                ))}
              </div>
              {/* Meta row */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <span style={{ fontSize: 12, color: 'var(--t4)' }}>
                  Joined {joinedDate(user.created_at)}
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ width: 7, height: 7, borderRadius: '50%', background: statusMeta.color }} />
                  <span style={{ fontSize: 12, color: 'var(--t3)' }}>{statusMeta.label}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Stat cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, minWidth: 360 }}>
            {[
              { label: 'Total',          value: violations.length },
              { label: 'Critical',       value: critical,         color: critical > 0 ? '#ef4444' : undefined },
              { label: 'This Week',      value: thisWeek },
              { label: 'Last Violation', value: lastVio ? relativeTime(lastVio) : 'Never', mono: true },
            ].map(({ label, value, color, mono }) => (
              <div key={label} className="card" style={{ padding: '12px 14px', textAlign: 'center' }}>
                <p style={{ fontSize: 10, fontWeight: 600, color: 'var(--t4)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>{label}</p>
                <p style={{
                  fontSize: typeof value === 'number' ? 24 : 14,
                  fontWeight: 700,
                  color: color ?? 'var(--t1)',
                  lineHeight: 1,
                  fontFamily: mono ? 'monospace' : undefined,
                }}>
                  {value}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── Tabs ── */}
      <div style={{ display: 'flex', gap: 0, borderBottom: '1px solid var(--border)', marginBottom: 20 }}>
        {[['violations', 'Violations'], ['overview', 'Overview']].map(([key, label]) => (
          <button key={key} onClick={() => setTab(key)}
            style={{
              padding: '10px 18px',
              fontSize: 13, fontWeight: 600,
              color: tab === key ? 'var(--accent)' : 'var(--t4)',
              background: 'none', border: 'none', cursor: 'pointer',
              borderBottom: tab === key ? '2px solid var(--accent)' : '2px solid transparent',
              marginBottom: -1, transition: 'color 0.15s',
            }}>
            {label}
            {key === 'violations' && violations.length > 0 && (
              <span style={{
                marginLeft: 6, fontSize: 10, fontWeight: 700,
                background: tab === key ? 'var(--accent)' : 'var(--bg-input)',
                color: tab === key ? '#fff' : 'var(--t4)',
                padding: '1px 6px', borderRadius: 99,
              }}>
                {violations.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* ── Tab content ── */}
      {tab === 'violations'
        ? <ViolationsTab violations={violations} loading={loadingVio} />
        : <OverviewTab violations={violations} />
      }

      {/* ── Modals ── */}
      {editOpen && (
        <EditUserModal
          user={user}
          onSave={() => { setEditOpen(false); fetchUser() }}
          onClose={() => setEditOpen(false)}
        />
      )}
      {resetOpen && (
        <ResetPasswordDialog
          user={user}
          onClose={() => setResetOpen(false)}
          onDone={(data) => {
            setResetOpen(false)
            if (data.emailSent) { setToast(`New password emailed to ${data.email}`); setTimeout(() => setToast(null), 3000) }
            else setCredentials([{ email: data.email, tempPassword: data.tempPassword }])
          }}
        />
      )}
      {credentials && <CredentialsDialog credentials={credentials} onClose={() => setCredentials(null)} />}
      {toast && <Toast message={toast} type="success" />}
      {suspendOpen && (
        <SuspendModal
          user={user}
          onConfirm={() => { setSuspendOpen(false); fetchUser() }}
          onClose={() => setSuspendOpen(false)}
        />
      )}
    </div>
  )
}
