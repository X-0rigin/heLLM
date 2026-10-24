import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Search, Plus, Users as UsersIcon, Pencil, Eye,
  ChevronLeft, ChevronRight, X, ChevronDown, Check,
  Copy, CheckCircle, MoreHorizontal, Mail, KeyRound, UserX,
} from 'lucide-react'
import api from '../lib/api'
import Modal from '../components/Modal'
import { SortIcon, ColFilter } from '../components/TableUtils'

// ── Constants ──────────────────────────────────────────────────────────────────

const ROLE_META = {
  owner:    { label: 'Owner',    bg: 'rgba(168,85,247,0.1)',  color: '#a855f7', border: 'rgba(168,85,247,0.25)',  avatar: '#a855f7' },
  admin:    { label: 'Admin',    bg: 'rgba(22,163,74,0.1)',   color: '#16a34a', border: 'rgba(22,163,74,0.25)',   avatar: '#16a34a' },
  manager:  { label: 'Manager', bg: 'rgba(37,99,235,0.1)',   color: '#2563eb', border: 'rgba(37,99,235,0.25)',   avatar: '#2563eb' },
  employee: { label: 'Employee',bg: 'rgba(107,114,128,0.1)', color: '#6b7280', border: 'rgba(107,114,128,0.25)', avatar: '#6b7280' },
}

const STATUS_META = {
  active:    { color: '#16a34a', label: 'Active'    },
  inactive:  { color: '#6b7280', label: 'Inactive'  },
  suspended: { color: '#ef4444', label: 'Suspended' },
}

const PAGE_SIZE = 20

// ── Helpers ────────────────────────────────────────────────────────────────────

function initials(name) {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/)
  if (parts.length === 1) return parts[0][0].toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

function relativeTime(ts) {
  if (!ts) return 'Never'
  const s = Math.floor((Date.now() - new Date(ts)) / 1000)
  if (s < 60)    return `${s}s ago`
  if (s < 3600)  return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

function violationColor(count) {
  if (!count) return '#9ca3af'
  if (count <= 5) return '#f59e0b'
  return '#ef4444'
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function StatCard({ label, value, sub }) {
  return (
    <div className="card" style={{ padding: '14px 20px' }}>
      <p style={{ fontSize: 11, fontWeight: 600, color: 'var(--t4)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>{label}</p>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
        <span style={{ fontSize: 28, fontWeight: 700, color: 'var(--t1)', lineHeight: 1 }}>{value}</span>
        {sub && <span style={{ fontSize: 12, color: 'var(--t4)' }}>{sub}</span>}
      </div>
    </div>
  )
}

function Avatar({ name, role, size = 32 }) {
  const meta = ROLE_META[role] ?? ROLE_META.employee
  return (
    <div style={{
      width: size, height: size, borderRadius: '50%',
      background: meta.avatar, color: '#fff',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: size * 0.375, fontWeight: 700, flexShrink: 0,
      letterSpacing: '0.02em',
    }}>
      {initials(name)}
    </div>
  )
}

function RoleBadge({ role }) {
  const meta = ROLE_META[role] ?? ROLE_META.employee
  return (
    <span style={{
      fontSize: 10, fontWeight: 600, padding: '2px 8px', borderRadius: 99,
      background: meta.bg, color: meta.color, border: `1px solid ${meta.border}`,
      textTransform: 'uppercase', letterSpacing: '0.05em', whiteSpace: 'nowrap',
    }}>
      {meta.label}
    </span>
  )
}

function StatusDot({ status }) {
  const meta = STATUS_META[status] ?? STATUS_META.inactive
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: meta.color, flexShrink: 0 }} />
      <span style={{ fontSize: 12, color: 'var(--t3)' }}>{meta.label}</span>
    </div>
  )
}

function GroupPill({ name, color }) {
  return (
    <span style={{
      fontSize: 10, fontWeight: 600, padding: '2px 7px', borderRadius: 99,
      background: color + '22', color, border: `1px solid ${color}44`,
      whiteSpace: 'nowrap',
    }}>
      {name}
    </span>
  )
}

// Multi-select for modal group picker
function MultiGroupSelect({ groups, selected, onChange, placeholder }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    function h(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  function toggle(id) {
    onChange(selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id])
  }

  const label = selected.length === 0
    ? placeholder
    : selected.length === 1
      ? (groups.find(g => g.id === selected[0])?.name ?? '1 group')
      : `${selected.length} groups`

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" onClick={() => setOpen(v => !v)}
        className="field-input w-full flex items-center justify-between text-left"
        style={{ cursor: 'pointer', fontSize: 13 }}
      >
        <span style={{ color: selected.length ? 'var(--t1)' : 'var(--t4)' }}>{label}</span>
        <ChevronDown size={13} style={{ color: 'var(--t4)', flexShrink: 0 }} />
      </button>
      {open && (
        <div style={{
          position: 'absolute', top: '110%', left: 0, right: 0, zIndex: 300,
          background: 'var(--bg-card)', border: '1px solid var(--border)',
          borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
          padding: 4, maxHeight: 200, overflowY: 'auto',
        }}>
          {groups.length === 0
            ? <p style={{ padding: '8px 12px', fontSize: 12, color: 'var(--t4)' }}>No groups yet</p>
            : groups.map(g => (
              <button key={g.id} type="button" onClick={() => toggle(g.id)}
                className="w-full flex items-center gap-2 rounded-md"
                style={{ padding: '7px 10px', background: 'none', border: 'none', cursor: 'pointer', fontSize: 13, color: 'var(--t2)', textAlign: 'left' }}
                onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-hover)'}
                onMouseLeave={e => e.currentTarget.style.background = 'none'}
              >
                <span style={{
                  width: 14, height: 14, borderRadius: 3, flexShrink: 0,
                  border: `1.5px solid ${selected.includes(g.id) ? g.color : 'var(--border-input)'}`,
                  background: selected.includes(g.id) ? g.color : 'transparent',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  {selected.includes(g.id) && <Check size={9} color="#fff" />}
                </span>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: g.color, flexShrink: 0 }} />
                {g.name}
              </button>
            ))
          }
        </div>
      )}
    </div>
  )
}

// Pagination — identical to Violations/Rules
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

// Bulk action bar
function BulkBar({ count, onSuspend, onClear }) {
  return (
    <div className="flex items-center gap-4 px-4 py-2.5 rounded-lg mb-3 animate-fade-in"
      style={{ background: 'rgba(37,99,235,0.07)', border: '1px solid rgba(37,99,235,0.18)' }}>
      <span className="text-sm font-medium" style={{ color: 'var(--t2)' }}>
        {count} user{count !== 1 ? 's' : ''} selected
      </span>
      <button onClick={onSuspend}
        className="text-sm font-semibold transition-opacity hover:opacity-70"
        style={{ color: '#ef4444', background: 'none', border: 'none', cursor: 'pointer' }}>
        Suspend Selected
      </button>
      <button onClick={onClear}
        className="text-xs transition-opacity hover:opacity-60"
        style={{ color: 'var(--t4)', background: 'none', border: 'none', cursor: 'pointer' }}>
        Clear Selection
      </button>
    </div>
  )
}

// Row actions dropdown
function RowActions({ user, onEdit, onView, onResendInvite, onSuspend }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    function h(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  const items = [
    { icon: Eye, label: 'View Details', color: 'var(--t3)', action: () => { setOpen(false); onView() } },
    { icon: Pencil, label: 'Edit User', color: 'var(--t3)', action: () => { setOpen(false); onEdit() } },
    { icon: Mail, label: 'Resend Invite', color: '#2563eb', action: () => { setOpen(false); onResendInvite() } },
    { icon: KeyRound, label: 'Reset Password', color: '#d97706', action: () => { setOpen(false); onResendInvite() } },
    ...(user.status === 'active' ? [
      { icon: UserX, label: 'Suspend', color: '#ef4444', action: () => { setOpen(false); onSuspend() } },
    ] : []),
  ]

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button onClick={() => setOpen(v => !v)}
        style={{ padding: '4px 6px', borderRadius: 6, border: 'none', background: open ? 'var(--bg-hover)' : 'none', cursor: 'pointer', color: '#6b7280', transition: 'all 0.15s' }}
        onMouseEnter={e => { if (!open) e.currentTarget.style.background = 'var(--bg-hover)' }}
        onMouseLeave={e => { if (!open) e.currentTarget.style.background = 'none' }}>
        <MoreHorizontal size={15} />
      </button>
      {open && (
        <div style={{
          position: 'absolute', right: 0, top: '110%', zIndex: 200, minWidth: 170,
          background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 8,
          boxShadow: '0 8px 24px rgba(0,0,0,0.12)', padding: 4,
        }}>
          {items.map((it, i) => (
            <button key={i} onClick={it.action}
              className="w-full flex items-center gap-2 rounded-md"
              style={{ padding: '7px 10px', background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, color: it.color, textAlign: 'left' }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-hover)'}
              onMouseLeave={e => e.currentTarget.style.background = 'none'}>
              <it.icon size={13} />
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Copyable credential field
function CredentialField({ label, value }) {
  const [copied, setCopied] = useState(false)
  function copy() {
    navigator.clipboard.writeText(value)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border-input)', borderRadius: 8, padding: '10px 12px' }}>
      <p style={{ fontSize: 10, fontWeight: 600, color: 'var(--t4)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>{label}</p>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--t1)', fontFamily: 'monospace', wordBreak: 'break-all' }}>{value}</span>
        <button type="button" onClick={copy}
          style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid var(--border-input)', background: copied ? 'rgba(22,163,74,0.08)' : 'var(--bg-card)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 500, color: copied ? '#16a34a' : 'var(--t3)', transition: 'all 0.15s', flexShrink: 0 }}>
          {copied ? <CheckCircle size={12} /> : <Copy size={12} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  )
}

// Add / Edit User modal
function UserModal({ user, groups, onSave, onClose }) {
  const isEdit = !!user
  const [name,           setName]           = useState(user?.name   ?? '')
  const [email,          setEmail]          = useState(user?.email  ?? '')
  const [role,           setRole]           = useState(user?.role   ?? 'employee')
  const [status,         setStatus]         = useState(user?.status ?? 'active')
  const [selectedGroups, setSelectedGroups] = useState(
    isEdit
      ? (user.groups ?? []).map(gName => groups.find(g => g.name === gName)?.id).filter(Boolean)
      : []
  )
  const [saving, setSaving]       = useState(false)
  const [error,  setError]        = useState('')
  const [credentials, setCredentials] = useState(null) // { email, tempPassword, emailSent }

  async function handleSave() {
    if (!isEdit && !email.trim()) return setError('Email is required')
    setSaving(true); setError('')
    try {
      let userId = user?.id
      if (isEdit) {
        await api.patch(`/users/${userId}`, { name: name.trim() || null, role, status })
        onSave()
      } else {
        const { data } = await api.post('/users', { email: email.trim(), name: name.trim() || null, role, status })
        userId = data.user.id
        await Promise.all(selectedGroups.map(gid => api.post(`/groups/${gid}/members`, { user_id: userId })))
        setCredentials({ email: data.user.email, tempPassword: data.tempPassword, emailSent: !!data.emailSent })
      }
    } catch (err) {
      setError(err.response?.data?.error ?? 'Failed to save user')
    } finally {
      setSaving(false)
    }
  }

  function handleDone() {
    onSave()
  }

  const [bothCopied, setBothCopied] = useState(false)
  function copyBoth() {
    if (!credentials) return
    navigator.clipboard.writeText(`Email: ${credentials.email}\nPassword: ${credentials.tempPassword}`)
    setBothCopied(true)
    setTimeout(() => setBothCopied(false), 2000)
  }

  const roles = ['employee', 'manager', 'admin']

  // ── Credentials view (shown after successful creation) ──
  if (credentials) {
    return (
      <Modal title="User Created" onClose={handleDone}>
        <div className="space-y-4">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', borderRadius: 8, background: 'rgba(22,163,74,0.06)', border: '1px solid rgba(22,163,74,0.15)' }}>
            <CheckCircle size={18} style={{ color: '#16a34a', flexShrink: 0 }} />
            <p style={{ fontSize: 12, color: 'var(--t2)', lineHeight: 1.5 }}>
              {credentials.emailSent
                ? <>Invite email sent to <strong>{credentials.email}</strong>. Credentials also shown below as backup.</>
                : <>Share these credentials with the employee.</>}
              <br />
              <strong style={{ color: '#dc2626' }}>This password will only be shown once.</strong>
            </p>
          </div>

          <CredentialField label="Email" value={credentials.email} />
          <CredentialField label="Temporary Password" value={credentials.tempPassword} />

          <div className="flex gap-2 pt-1">
            <button type="button" onClick={copyBoth}
              className="modal-btn-cancel" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {bothCopied ? <CheckCircle size={13} style={{ color: '#16a34a' }} /> : <Copy size={13} />}
              {bothCopied ? 'Copied!' : 'Copy Both'}
            </button>
            <button type="button" onClick={handleDone} className="modal-btn-save">
              Done
            </button>
          </div>

          <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--bg-input)', border: '1px solid var(--border-input)' }}>
            <p style={{ fontSize: 11, fontWeight: 600, color: 'var(--t3)', marginBottom: 6 }}>Employee should:</p>
            <ol style={{ fontSize: 11, color: 'var(--t4)', lineHeight: 1.8, paddingLeft: 16, margin: 0 }}>
              <li>Install the heLLM Guard extension</li>
              <li>Log in with these credentials</li>
              <li>Change password on first login</li>
            </ol>
          </div>
        </div>
      </Modal>
    )
  }

  // ── Normal form view ──
  return (
    <Modal title={isEdit ? 'Edit User' : 'Add User'} onClose={onClose}>
      <div className="space-y-4">
        {error && (
          <p className="text-xs px-3 py-2 rounded-lg"
            style={{ background: 'rgba(239,68,68,0.08)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.2)' }}>
            {error}
          </p>
        )}

        {!isEdit && (
          <div>
            <label className="field-label">Email *</label>
            <input autoFocus type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="alice@company.com" className="field-input" />
          </div>
        )}

        <div>
          <label className="field-label">Full Name <span style={{ color: 'var(--t5)', fontWeight: 400 }}>(optional)</span></label>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Alice Johnson" className="field-input" />
        </div>

        <div>
          <label className="field-label">Role</label>
          <div className="flex gap-1 p-1 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-input)', width: 'fit-content' }}>
            {roles.map(r => {
              const meta = ROLE_META[r]
              return (
                <button key={r} type="button" onClick={() => setRole(r)}
                  className="px-3 py-1 rounded-md text-xs font-medium transition-all"
                  style={role === r ? { background: meta.avatar, color: '#fff' } : { background: 'transparent', color: 'var(--t3)' }}>
                  {meta.label}
                </button>
              )
            })}
          </div>
        </div>

        {!isEdit && (
          <div>
            <label className="field-label">Groups <span style={{ color: 'var(--t5)', fontWeight: 400 }}>(optional)</span></label>
            <MultiGroupSelect groups={groups} selected={selectedGroups} onChange={setSelectedGroups} placeholder="Select groups…" />
          </div>
        )}

        {isEdit && (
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
        )}

        <div className="flex gap-2 pt-1">
          <button type="button" onClick={onClose} className="modal-btn-cancel">Cancel</button>
          <button type="button" onClick={handleSave} disabled={saving} className="modal-btn-save">
            {saving && <span className="btn-spinner" />}
            {saving ? 'Saving…' : isEdit ? 'Save Changes' : 'Add User'}
          </button>
        </div>
      </div>
    </Modal>
  )
}


// ── Page ───────────────────────────────────────────────────────────────────────

export default function Users() {
  const navigate = useNavigate()
  const [users,   setUsers]   = useState([])
  const [groups,  setGroups]  = useState([])
  const [loading, setLoading] = useState(true)

  // Search + column filters
  const [search,       setSearch]       = useState('')
  const [roleFilter,   setRoleFilter]   = useState('')
  const [groupFilter,  setGroupFilter]  = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  // Sorting
  const [sortCol, setSortCol] = useState('')
  const [sortDir, setSortDir] = useState('asc')

  // Table state
  const [selected,    setSelected]    = useState(new Set())
  const [page,        setPage]        = useState(0)
  const masterCheckRef = useRef(null)

  // Modals
  const [addOpen,  setAddOpen]  = useState(false)
  const [editUser, setEditUser] = useState(null)

  const [total, setTotal] = useState(0)

  // ── Fetch users (debounced, backend-filtered) ──────────────────────────────────
  const fetchUsers = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (search)       params.set('search', search)
      if (roleFilter)   params.set('role',   roleFilter)
      if (groupFilter)  params.set('group',  groupFilter)
      if (statusFilter) params.set('status', statusFilter)
      const res = await api.get(`/users?${params}`)
      setUsers(res.data.users)
      setTotal(res.data.total ?? res.data.users.length)
    } catch { /* silent */ } finally { setLoading(false) }
  }, [search, roleFilter, groupFilter, statusFilter])

  // Fetch groups once on mount (for filter dropdown)
  useEffect(() => {
    api.get('/groups').then(r => setGroups(r.data.groups)).catch(() => {})
  }, [])

  // Debounce: 300ms on filter changes
  useEffect(() => {
    const timer = setTimeout(fetchUsers, 300)
    return () => clearTimeout(timer)
  }, [fetchUsers])

  // Reset to page 0 on any filter change
  useEffect(() => { setPage(0) }, [search, roleFilter, groupFilter, statusFilter])

  const fetchAll = fetchUsers   // alias so modal onSaved callbacks still work

  // ── Derived stats ─────────────────────────────────────────────────────────────
  const totalUsers  = total
  const activeUsers = users.filter(u => u.status === 'active').length
  const totalGroups = groups.length

  // ── Sorting ───────────────────────────────────────────────────────────────────
  function toggleSort(col) {
    if (sortCol === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortCol(col); setSortDir('asc') }
  }

  // ── Sorting only — filtering is done by the backend ───────────────────────────
  const sortedFiltered = useMemo(() => {
    if (!sortCol) return users
    return [...users].sort((a, b) => {
      let va = '', vb = ''
      if (sortCol === 'name')       { va = a.name  ?? ''; vb = b.name  ?? '' }
      if (sortCol === 'role')       { va = a.role  ?? ''; vb = b.role  ?? '' }
      if (sortCol === 'status')     { va = a.status ?? ''; vb = b.status ?? '' }
      if (sortCol === 'violations') { va = a.violation_count ?? 0; vb = b.violation_count ?? 0; return sortDir === 'asc' ? va - vb : vb - va }
      if (sortCol === 'last')       { va = a.last_violation_at ?? ''; vb = b.last_violation_at ?? '' }
      return sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va)
    })
  }, [users, sortCol, sortDir])

  const totalPages = Math.max(1, Math.ceil(sortedFiltered.length / PAGE_SIZE))
  const pageUsers  = sortedFiltered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  // ── Selection ─────────────────────────────────────────────────────────────────
  const allSelected  = pageUsers.length > 0 && pageUsers.every(u => selected.has(u.id))
  const someSelected = pageUsers.some(u => selected.has(u.id)) && !allSelected
  useEffect(() => {
    if (masterCheckRef.current) masterCheckRef.current.indeterminate = someSelected
  }, [someSelected])

  function toggleAll() {
    if (allSelected || someSelected) {
      setSelected(prev => { const n = new Set(prev); pageUsers.forEach(u => n.delete(u.id)); return n })
    } else {
      setSelected(prev => { const n = new Set(prev); pageUsers.forEach(u => n.add(u.id)); return n })
    }
  }
  function toggleOne(id) {
    setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  // ── Bulk suspend ──────────────────────────────────────────────────────────────
  async function bulkSuspend() {
    await Promise.all([...selected].map(id => api.patch(`/users/${id}`, { status: 'inactive' })))
    setSelected(new Set()); fetchAll()
  }

  // ── Resend invite ─────────────────────────────────────────────────────────────
  async function resendInvite(userId) {
    try {
      await api.post(`/users/${userId}/resend-invite`)
      fetchAll()
    } catch { /* silent */ }
  }

  // ── Suspend single user ───────────────────────────────────────────────────────
  async function suspendUser(userId) {
    try {
      await api.patch(`/users/${userId}`, { status: 'inactive' })
      fetchAll()
    } catch { /* silent */ }
  }

  // ── Column header style ───────────────────────────────────────────────────────
  const thClass = 'px-4 py-3 text-left text-[10px] uppercase tracking-widest font-medium'
  const thStyle = { color: 'var(--t4)', userSelect: 'none' }
  const thSort  = { ...thStyle, cursor: 'pointer' }

  return (
    <div className="p-6 animate-fade-in">

      {/* ── Page header ── */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-lg font-semibold" style={{ color: 'var(--t1)' }}>Users</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--t3)' }}>
            {totalUsers} member{totalUsers !== 1 ? 's' : ''} across {totalGroups} group{totalGroups !== 1 ? 's' : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => navigate('/groups')}
            style={{ padding: '7px 14px', borderRadius: 8, fontSize: 13, fontWeight: 500, border: '1px solid var(--border-input)', background: 'transparent', color: 'var(--t2)', cursor: 'pointer' }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--accent-border)'; e.currentTarget.style.color = 'var(--accent)' }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border-input)'; e.currentTarget.style.color = 'var(--t2)' }}
          >
            Manage Groups
          </button>
          <button onClick={() => setAddOpen(true)}
            className="flex items-center gap-1.5 btn btn-primary">
            <Plus size={14} /> Add User
          </button>
        </div>
      </div>

      {/* ── Stats row ── */}
      <div className="grid grid-cols-3 gap-4 mb-6">
        <StatCard label="Total Users"  value={totalUsers} />
        <StatCard label="Active Users" value={activeUsers} sub={totalUsers ? `${Math.round(activeUsers / totalUsers * 100)}%` : undefined} />
        <StatCard label="Groups"       value={totalGroups} />
      </div>

      {/* ── Search + count ── */}
      <div className="flex items-center gap-3 mb-3">
        <div className="relative flex-1 max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--t4)' }} />
          <input
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(0) }}
            className="field-input with-icon"
            placeholder="Search by name or email…"
          />
        </div>
        {(search || roleFilter || groupFilter || statusFilter) && (
          <button onClick={() => { setSearch(''); setRoleFilter(''); setGroupFilter(''); setStatusFilter(''); setPage(0) }}
            style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border-input)', background: 'none', color: 'var(--t4)', cursor: 'pointer', fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}>
            <X size={11} /> Clear filters
          </button>
        )}
        <span className="text-xs font-mono ml-auto shrink-0" style={{ color: 'var(--t5)' }}>
          {total} user{total !== 1 ? 's' : ''}
        </span>
      </div>

      {/* ── Bulk bar ── */}
      {selected.size > 0 && (
        <BulkBar count={selected.size} onSuspend={bulkSuspend} onClear={() => setSelected(new Set())} />
      )}

      {/* ── Table ── */}
      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border)' }}>

              {/* Checkbox */}
              <th className="px-4 py-3 w-10">
                <input ref={masterCheckRef} type="checkbox"
                  checked={allSelected} onChange={toggleAll}
                  className="rounded cursor-pointer accent-blue-600" />
              </th>

              {/* User — sortable */}
              <th className={thClass} style={thSort} onClick={() => toggleSort('name')}>
                <span className="inline-flex items-center">
                  User <SortIcon col="name" sortCol={sortCol} sortDir={sortDir} />
                </span>
              </th>

              {/* Role — sortable + filterable */}
              <th className={thClass} style={thSort} onClick={() => toggleSort('role')}>
                <span className="inline-flex items-center">
                  Role <SortIcon col="role" sortCol={sortCol} sortDir={sortDir} />
                  <ColFilter value={roleFilter} onChange={v => { setRoleFilter(v); setPage(0) }} options={[
                    { value: '',         label: 'All Roles' },
                    { value: 'owner',    label: 'Owner'     },
                    { value: 'employee', label: 'Employee'  },
                    { value: 'manager',  label: 'Manager'   },
                    { value: 'admin',    label: 'Admin'     },
                  ]} />
                </span>
              </th>

              {/* Groups — filterable */}
              <th className={thClass} style={thStyle}>
                <span className="inline-flex items-center">
                  Groups
                  <ColFilter value={groupFilter} onChange={v => { setGroupFilter(v); setPage(0) }} options={[
                    { value: '', label: 'All Groups' },
                    ...groups.map(g => ({ value: String(g.id), label: g.name })),
                  ]} />
                </span>
              </th>

              {/* Violations — sortable */}
              <th className={thClass} style={thSort} onClick={() => toggleSort('violations')}>
                <span className="inline-flex items-center">
                  Violations <SortIcon col="violations" sortCol={sortCol} sortDir={sortDir} />
                </span>
              </th>

              {/* Last Active — sortable */}
              <th className={thClass} style={thSort} onClick={() => toggleSort('last')}>
                <span className="inline-flex items-center">
                  Last Active <SortIcon col="last" sortCol={sortCol} sortDir={sortDir} />
                </span>
              </th>

              {/* Status — sortable + filterable */}
              <th className={thClass} style={thSort} onClick={() => toggleSort('status')}>
                <span className="inline-flex items-center">
                  Status <SortIcon col="status" sortCol={sortCol} sortDir={sortDir} />
                  <ColFilter value={statusFilter} onChange={v => { setStatusFilter(v); setPage(0) }} options={[
                    { value: '',          label: 'All Status' },
                    { value: 'active',    label: 'Active'     },
                    { value: 'inactive',  label: 'Inactive'   },
                    { value: 'suspended', label: 'Suspended'  },
                  ]} />
                </span>
              </th>

              {/* Actions */}
              <th className={thClass} style={{ ...thStyle, textAlign: 'center' }}>Actions</th>
            </tr>
          </thead>

          <tbody>
            {loading ? (
              <tr><td colSpan={8} style={{ padding: 48, textAlign: 'center', color: 'var(--t4)', fontSize: 13 }}>Loading…</td></tr>
            ) : pageUsers.length === 0 ? (
              <tr><td colSpan={8} style={{ padding: 48, textAlign: 'center' }}>
                <UsersIcon size={28} style={{ color: 'var(--t5)', margin: '0 auto 8px' }} />
                <p style={{ fontSize: 13, color: 'var(--t4)' }}>No users found</p>
              </td></tr>
            ) : pageUsers.map((u, i) => (
              <tr key={u.id}
                style={{
                  borderBottom: i < pageUsers.length - 1 ? '1px solid var(--border)' : 'none',
                  background: selected.has(u.id) ? 'rgba(37,99,235,0.04)' : 'transparent',
                  transition: 'background 0.1s',
                }}
                onMouseEnter={e => { if (!selected.has(u.id)) e.currentTarget.style.background = 'var(--bg-hover)' }}
                onMouseLeave={e => { if (!selected.has(u.id)) e.currentTarget.style.background = 'transparent' }}
              >
                {/* Checkbox */}
                <td className="px-4 py-3 w-10">
                  <input type="checkbox" checked={selected.has(u.id)} onChange={() => toggleOne(u.id)}
                    className="rounded cursor-pointer accent-blue-600" />
                </td>

                {/* User */}
                <td className="px-4 py-3">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Avatar name={u.name} role={u.role} />
                    <div style={{ minWidth: 0 }}>
                      <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--t1)', lineHeight: 1.3, whiteSpace: 'nowrap' }}>{u.name || '—'}</p>
                      <p style={{ fontSize: 11, color: 'var(--t4)', marginTop: 1, whiteSpace: 'nowrap' }}>{u.email}</p>
                    </div>
                  </div>
                </td>

                {/* Role */}
                <td className="px-4 py-3"><RoleBadge role={u.role} /></td>

                {/* Groups */}
                <td className="px-4 py-3" style={{ maxWidth: 200 }}>
                  {u.groups?.length > 0 ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {u.groups.map(gName => {
                        const g = groups.find(x => x.name === gName)
                        return <GroupPill key={gName} name={gName} color={g?.color ?? '#6b7280'} />
                      })}
                    </div>
                  ) : (
                    <span style={{ fontSize: 11, color: 'var(--t5)' }}>—</span>
                  )}
                </td>

                {/* Violations */}
                <td className="px-4 py-3">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ width: 7, height: 7, borderRadius: '50%', background: violationColor(u.violation_count), flexShrink: 0 }} />
                    <span style={{ fontSize: 13, color: 'var(--t2)', fontVariantNumeric: 'tabular-nums' }}>
                      {u.violation_count ?? 0}
                    </span>
                  </div>
                </td>

                {/* Last Active */}
                <td className="px-4 py-3">
                  <span style={{ fontSize: 12, color: 'var(--t4)', fontFamily: 'monospace' }}>
                    {relativeTime(u.last_violation_at)}
                  </span>
                </td>

                {/* Status */}
                <td className="px-4 py-3"><StatusDot status={u.status} /></td>

                {/* Actions */}
                <td className="px-4 py-3">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <RowActions
                      user={u}
                      onEdit={() => setEditUser(u)}
                      onView={() => navigate(`/users/${u.id}`)}
                      onResendInvite={() => resendInvite(u.id)}
                      onSuspend={() => suspendUser(u.id)}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* ── Pagination ── */}
      <div className="flex items-center justify-between mt-4">
        <p style={{ fontSize: 12, color: 'var(--t4)' }}>
          {sortedFiltered.length > 0
            ? `Showing ${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, sortedFiltered.length)} of ${sortedFiltered.length}`
            : 'No results'}
        </p>
        <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
      </div>

      {/* ── Modals ── */}
      {addOpen  && <UserModal groups={groups} onSave={() => { setAddOpen(false); fetchAll() }} onClose={() => setAddOpen(false)} />}
      {editUser && <UserModal user={editUser} groups={groups} onSave={() => { setEditUser(null); fetchAll() }} onClose={() => setEditUser(null)} />}
    </div>
  )
}
