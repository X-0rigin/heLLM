import { useState, useEffect, useRef, useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  ArrowLeft, Search, Plus, UserRound, Trash2,
  Check, ChevronDown, X,
} from 'lucide-react'
import api from '../lib/api'
import { SortIcon } from '../components/TableUtils'

// ── Constants ──────────────────────────────────────────────────────────────────

const PRESET_COLORS = ['#16a34a','#2563eb','#d97706','#dc2626','#7c3aed','#0f766e','#db2777','#64748b']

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

// Searchable dropdown to add a non-member
function AddMemberDropdown({ nonMembers, onAdd, loading }) {
  const [open,    setOpen]    = useState(false)
  const [search,  setSearch]  = useState('')
  const [adding,  setAdding]  = useState(null)
  const ref = useRef(null)

  useEffect(() => {
    function h(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  const filtered = useMemo(() => {
    const q = search.toLowerCase()
    return nonMembers.filter(u =>
      !q || u.name?.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
    )
  }, [nonMembers, search])

  async function pick(user) {
    setAdding(user.id)
    await onAdd(user.id)
    setAdding(null)
    setOpen(false)
    setSearch('')
  }

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        disabled={loading}
        className="flex items-center gap-1.5 btn btn-primary"
        style={{ opacity: loading ? 0.6 : 1 }}
      >
        <Plus size={14} /> Add Member <ChevronDown size={12} />
      </button>
      {open && (
        <div style={{
          position: 'absolute', top: '110%', right: 0, zIndex: 300, width: 280,
          background: 'var(--bg-card)', border: '1px solid var(--border)',
          borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.14)',
          padding: 8,
        }}>
          {/* Search inside dropdown */}
          <div className="relative mb-2">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--t4)' }} />
            <input
              autoFocus
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="field-input with-icon"
              style={{ fontSize: 12, padding: '6px 10px 6px 28px' }}
              placeholder="Search users…"
            />
          </div>
          <div style={{ maxHeight: 220, overflowY: 'auto' }}>
            {filtered.length === 0 ? (
              <p style={{ padding: '8px 10px', fontSize: 12, color: 'var(--t4)' }}>
                {nonMembers.length === 0 ? 'All users are already members' : 'No match'}
              </p>
            ) : filtered.map(u => (
              <button key={u.id} type="button" onClick={() => pick(u)}
                disabled={adding === u.id}
                className="w-full flex items-center gap-2 rounded-md"
                style={{ padding: '7px 8px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left' }}
                onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-hover)'}
                onMouseLeave={e => e.currentTarget.style.background = 'none'}
              >
                <Avatar name={u.name} role={u.role} size={26} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--t1)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.name || u.email}</p>
                  <p style={{ fontSize: 10, color: 'var(--t4)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.email}</p>
                </div>
                {adding === u.id
                  ? <span className="btn-spinner" style={{ width: 12, height: 12 }} />
                  : <Check size={12} style={{ color: 'var(--t5)', opacity: 0.5 }} />
                }
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ── Page ───────────────────────────────────────────────────────────────────────

export default function GroupDetail() {
  const { id } = useParams()
  const navigate = useNavigate()

  const [group,      setGroup]      = useState(null)
  const [allUsers,   setAllUsers]   = useState([])
  const [loading,    setLoading]    = useState(true)
  const [loadingUsers, setLoadingUsers] = useState(true)
  const [error,      setError]      = useState('')

  // Inline edit state
  const [editing,   setEditing]   = useState(false)
  const [editName,  setEditName]  = useState('')
  const [editDesc,  setEditDesc]  = useState('')
  const [editColor, setEditColor] = useState('')
  const [saving,    setSaving]    = useState(false)
  const [saveErr,   setSaveErr]   = useState('')

  // Member table state
  const [memberSearch, setMemberSearch] = useState('')
  const [sortCol, setSortCol] = useState('name')
  const [sortDir, setSortDir] = useState('asc')
  const [removeId,  setRemoveId]  = useState(null)
  const [removing,  setRemoving]  = useState(false)

  // ── Fetch ─────────────────────────────────────────────────────────────────────
  async function fetchGroup() {
    try {
      const { data } = await api.get(`/groups/${id}`)
      setGroup(data.group)
    } catch (err) {
      setError(err.response?.data?.error ?? 'Failed to load group')
    } finally {
      setLoading(false)
    }
  }

  async function fetchAllUsers() {
    try {
      const { data } = await api.get('/users')
      setAllUsers(data.users)
    } catch { /* silent */ } finally { setLoadingUsers(false) }
  }

  useEffect(() => {
    fetchGroup()
    fetchAllUsers()
  }, [id])

  // ── Inline edit ───────────────────────────────────────────────────────────────
  function startEdit() {
    setEditName(group.name)
    setEditDesc(group.description ?? '')
    setEditColor(group.color)
    setSaveErr('')
    setEditing(true)
  }

  function cancelEdit() {
    setEditing(false)
    setSaveErr('')
  }

  async function handleSave() {
    if (!editName.trim()) return setSaveErr('Name is required')
    setSaving(true); setSaveErr('')
    try {
      await api.patch(`/groups/${id}`, { name: editName.trim(), description: editDesc.trim() || null, color: editColor })
      await fetchGroup()
      setEditing(false)
    } catch (err) {
      setSaveErr(err.response?.data?.error ?? 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  // ── Add / Remove members ──────────────────────────────────────────────────────
  const memberIds = new Set((group?.members ?? []).map(m => m.id))
  const nonMembers = allUsers.filter(u => !memberIds.has(u.id) && u.status !== 'inactive')

  async function addMember(userId) {
    await api.post(`/groups/${id}/members`, { user_id: userId })
    fetchGroup()
  }

  async function removeMember(userId) {
    setRemoving(true)
    try {
      await api.delete(`/groups/${id}/members/${userId}`)
      setRemoveId(null)
      fetchGroup()
    } catch { /* silent */ } finally { setRemoving(false) }
  }

  // ── Sorting + filtering ───────────────────────────────────────────────────────
  function toggleSort(col) {
    if (sortCol === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortCol(col); setSortDir('asc') }
  }

  const sortedMembers = useMemo(() => {
    if (!group) return []
    const q = memberSearch.toLowerCase()
    let rows = group.members.filter(m =>
      !q || m.name?.toLowerCase().includes(q) || m.email.toLowerCase().includes(q)
    )
    if (sortCol) {
      rows = [...rows].sort((a, b) => {
        if (sortCol === 'violations') { return sortDir === 'asc' ? (a.violation_count ?? 0) - (b.violation_count ?? 0) : (b.violation_count ?? 0) - (a.violation_count ?? 0) }
        let va = '', vb = ''
        if (sortCol === 'name')   { va = a.name   ?? ''; vb = b.name   ?? '' }
        if (sortCol === 'role')   { va = a.role   ?? ''; vb = b.role   ?? '' }
        if (sortCol === 'status') { va = a.status ?? ''; vb = b.status ?? '' }
        if (sortCol === 'last')   { va = a.last_violation_at ?? ''; vb = b.last_violation_at ?? '' }
        return sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va)
      })
    }
    return rows
  }, [group, memberSearch, sortCol, sortDir])

  // ─────────────────────────────────────────────────────────────────────────────
  const thClass = 'px-4 py-3 text-left text-[10px] uppercase tracking-widest font-medium'
  const thStyle = { color: 'var(--t4)', userSelect: 'none' }
  const thSort  = { ...thStyle, cursor: 'pointer' }

  if (loading) {
    return (
      <div className="p-6 animate-fade-in" style={{ color: 'var(--t4)', fontSize: 14 }}>Loading…</div>
    )
  }

  if (error || !group) {
    return (
      <div className="p-6 animate-fade-in">
        <button onClick={() => navigate('/groups')} className="flex items-center gap-1.5 mb-4 text-sm" style={{ color: 'var(--t3)', background: 'none', border: 'none', cursor: 'pointer' }}>
          <ArrowLeft size={14} /> Back to Groups
        </button>
        <p style={{ color: '#ef4444', fontSize: 14 }}>{error || 'Group not found'}</p>
      </div>
    )
  }

  return (
    <div className="p-6 animate-fade-in">

      {/* ── Back nav ── */}
      <button onClick={() => navigate('/groups')}
        className="flex items-center gap-1.5 mb-5 text-sm font-medium transition-colors"
        style={{ color: 'var(--t3)', background: 'none', border: 'none', cursor: 'pointer' }}
        onMouseEnter={e => e.currentTarget.style.color = 'var(--t1)'}
        onMouseLeave={e => e.currentTarget.style.color = 'var(--t3)'}
      >
        <ArrowLeft size={14} /> Back to Groups
      </button>

      {/* ── Group info card ── */}
      <div className="card mb-6" style={{ padding: '20px 24px' }}>
        {editing ? (
          <div className="space-y-4">
            {saveErr && (
              <p className="text-xs px-3 py-2 rounded-lg"
                style={{ background: 'rgba(239,68,68,0.08)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.2)' }}>
                {saveErr}
              </p>
            )}
            <div className="flex gap-4 items-start">
              <div style={{ flex: 1 }}>
                <label className="field-label">Name *</label>
                <input value={editName} onChange={e => setEditName(e.target.value)} className="field-input" />
              </div>
              <div style={{ flex: 2 }}>
                <label className="field-label">Description</label>
                <input value={editDesc} onChange={e => setEditDesc(e.target.value)} placeholder="What does this group do?" className="field-input" />
              </div>
            </div>
            <div>
              <label className="field-label">Color</label>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                {PRESET_COLORS.map(c => (
                  <button key={c} type="button" onClick={() => setEditColor(c)}
                    style={{
                      width: 26, height: 26, borderRadius: '50%', background: c, border: 'none',
                      cursor: 'pointer', outline: editColor === c ? `2px solid ${c}` : '2px solid transparent',
                      outlineOffset: 2, transition: 'outline 0.1s',
                    }}
                  />
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={cancelEdit} className="modal-btn-cancel">Cancel</button>
              <button type="button" onClick={handleSave} disabled={saving} className="modal-btn-save">
                {saving && <span className="btn-spinner" />}
                {saving ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-4">
              <div style={{
                width: 44, height: 44, borderRadius: 10,
                background: group.color + '22', border: `2px solid ${group.color}44`,
                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              }}>
                <span style={{ width: 18, height: 18, borderRadius: '50%', background: group.color }} />
              </div>
              <div>
                <h1 className="text-lg font-semibold" style={{ color: 'var(--t1)' }}>{group.name}</h1>
                <p className="text-sm mt-0.5" style={{ color: 'var(--t3)' }}>
                  {group.description || <span style={{ color: 'var(--t5)', fontStyle: 'italic' }}>No description</span>}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span style={{ fontSize: 13, color: 'var(--t4)' }}>
                {group.members.length} member{group.members.length !== 1 ? 's' : ''}
              </span>
              <button onClick={startEdit}
                style={{ padding: '6px 14px', borderRadius: 8, fontSize: 13, fontWeight: 500, border: '1px solid var(--border-input)', background: 'transparent', color: 'var(--t2)', cursor: 'pointer' }}
                onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--accent-border)'; e.currentTarget.style.color = 'var(--accent)' }}
                onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border-input)'; e.currentTarget.style.color = 'var(--t2)' }}>
                Edit
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── Members section ── */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold" style={{ color: 'var(--t1)' }}>Members</h2>
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--t4)' }} />
            <input
              value={memberSearch}
              onChange={e => setMemberSearch(e.target.value)}
              className="field-input with-icon"
              style={{ fontSize: 12, padding: '5px 10px 5px 28px', width: 200 }}
              placeholder="Search members…"
            />
          </div>
          {memberSearch && (
            <button onClick={() => setMemberSearch('')}
              style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid var(--border-input)', background: 'none', color: 'var(--t4)', cursor: 'pointer', fontSize: 11, display: 'flex', alignItems: 'center', gap: 3 }}>
              <X size={10} /> Clear
            </button>
          )}
        </div>
        <AddMemberDropdown nonMembers={nonMembers} onAdd={addMember} loading={loadingUsers} />
      </div>

      {/* ── Members table ── */}
      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border)' }}>
              <th className={thClass} style={thSort} onClick={() => toggleSort('name')}>
                <span className="inline-flex items-center">
                  User <SortIcon col="name" sortCol={sortCol} sortDir={sortDir} />
                </span>
              </th>
              <th className={thClass} style={thSort} onClick={() => toggleSort('role')}>
                <span className="inline-flex items-center">
                  Role <SortIcon col="role" sortCol={sortCol} sortDir={sortDir} />
                </span>
              </th>
              <th className={thClass} style={thSort} onClick={() => toggleSort('violations')}>
                <span className="inline-flex items-center">
                  Violations <SortIcon col="violations" sortCol={sortCol} sortDir={sortDir} />
                </span>
              </th>
              <th className={thClass} style={thSort} onClick={() => toggleSort('last')}>
                <span className="inline-flex items-center">
                  Last Active <SortIcon col="last" sortCol={sortCol} sortDir={sortDir} />
                </span>
              </th>
              <th className={thClass} style={thSort} onClick={() => toggleSort('status')}>
                <span className="inline-flex items-center">
                  Status <SortIcon col="status" sortCol={sortCol} sortDir={sortDir} />
                </span>
              </th>
              <th className={thClass} style={{ ...thStyle, textAlign: 'center' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {sortedMembers.length === 0 ? (
              <tr><td colSpan={6} style={{ padding: 48, textAlign: 'center' }}>
                <UserRound size={28} style={{ color: 'var(--t5)', margin: '0 auto 8px' }} />
                <p style={{ fontSize: 13, color: 'var(--t4)' }}>
                  {memberSearch ? 'No members match your search' : 'No members yet. Add someone above.'}
                </p>
              </td></tr>
            ) : sortedMembers.map((m, i) => (
              <tr key={m.id}
                style={{
                  borderBottom: i < sortedMembers.length - 1 ? '1px solid var(--border)' : 'none',
                  transition: 'background 0.1s',
                }}
                onMouseEnter={e => { e.currentTarget.style.background = 'var(--bg-hover)' }}
                onMouseLeave={e => { e.currentTarget.style.background = 'transparent' }}
              >
                {/* User */}
                <td className="px-4 py-3">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Avatar name={m.name} role={m.role} />
                    <div style={{ minWidth: 0 }}>
                      <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--t1)', lineHeight: 1.3, whiteSpace: 'nowrap' }}>{m.name || '—'}</p>
                      <p style={{ fontSize: 11, color: 'var(--t4)', marginTop: 1, whiteSpace: 'nowrap' }}>{m.email}</p>
                    </div>
                  </div>
                </td>

                {/* Role */}
                <td className="px-4 py-3"><RoleBadge role={m.role} /></td>

                {/* Violations */}
                <td className="px-4 py-3">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ width: 7, height: 7, borderRadius: '50%', background: violationColor(m.violation_count), flexShrink: 0 }} />
                    <span style={{ fontSize: 13, color: 'var(--t2)', fontVariantNumeric: 'tabular-nums' }}>
                      {m.violation_count ?? 0}
                    </span>
                  </div>
                </td>

                {/* Last Active */}
                <td className="px-4 py-3">
                  <span style={{ fontSize: 12, color: 'var(--t4)', fontFamily: 'monospace' }}>
                    {relativeTime(m.last_violation_at)}
                  </span>
                </td>

                {/* Status */}
                <td className="px-4 py-3"><StatusDot status={m.status} /></td>

                {/* Remove */}
                <td className="px-4 py-3">
                  {removeId === m.id ? (
                    <div className="flex items-center justify-center gap-2">
                      <span style={{ fontSize: 11, color: 'var(--t3)' }}>Remove?</span>
                      <button onClick={() => removeMember(m.id)} disabled={removing}
                        style={{ padding: '2px 8px', borderRadius: 5, fontSize: 11, fontWeight: 600, background: '#ef4444', color: '#fff', border: 'none', cursor: 'pointer', opacity: removing ? 0.6 : 1 }}>
                        {removing ? '…' : 'Yes'}
                      </button>
                      <button onClick={() => setRemoveId(null)}
                        style={{ padding: '2px 8px', borderRadius: 5, fontSize: 11, background: 'none', color: 'var(--t4)', border: '1px solid var(--border-input)', cursor: 'pointer' }}>
                        No
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', justifyContent: 'center' }}>
                      <button title="Remove from group" onClick={() => setRemoveId(m.id)}
                        style={{ padding: '4px 6px', borderRadius: 6, border: 'none', background: 'none', cursor: 'pointer', color: '#6b7280', transition: 'all 0.15s' }}
                        onMouseEnter={e => { e.currentTarget.style.color = '#ef4444'; e.currentTarget.style.background = 'rgba(239,68,68,0.08)' }}
                        onMouseLeave={e => { e.currentTarget.style.color = '#6b7280'; e.currentTarget.style.background = 'none' }}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
