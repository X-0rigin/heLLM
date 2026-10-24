import { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, Plus, UsersRound, Pencil, Trash2, X, ChevronRight } from 'lucide-react'
import api from '../lib/api'
import Modal from '../components/Modal'
import { SortIcon } from '../components/TableUtils'

// ── Constants ──────────────────────────────────────────────────────────────────

const PRESET_COLORS = ['#16a34a','#2563eb','#d97706','#dc2626','#7c3aed','#0f766e','#db2777','#64748b']

// ── GroupModal ─────────────────────────────────────────────────────────────────

function GroupModal({ group, onSave, onClose }) {
  const isEdit = !!group
  const [name,   setName]  = useState(group?.name        ?? '')
  const [desc,   setDesc]  = useState(group?.description ?? '')
  const [color,  setColor] = useState(group?.color       ?? '#2563eb')
  const [saving, setSaving] = useState(false)
  const [error,  setError]  = useState('')

  async function handleSave() {
    if (!name.trim()) return setError('Group name is required')
    setSaving(true); setError('')
    try {
      if (isEdit) {
        await api.patch(`/groups/${group.id}`, { name: name.trim(), description: desc.trim() || null, color })
      } else {
        await api.post('/groups', { name: name.trim(), description: desc.trim() || null, color })
      }
      onSave()
    } catch (err) {
      setError(err.response?.data?.error ?? 'Failed to save group')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title={isEdit ? 'Edit Group' : 'New Group'} onClose={onClose}>
      <div className="space-y-4">
        {error && (
          <p className="text-xs px-3 py-2 rounded-lg"
            style={{ background: 'rgba(239,68,68,0.08)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.2)' }}>
            {error}
          </p>
        )}

        <div>
          <label className="field-label">Name *</label>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Engineering" className="field-input" />
        </div>

        <div>
          <label className="field-label">Description <span style={{ color: 'var(--t5)', fontWeight: 400 }}>(optional)</span></label>
          <input value={desc} onChange={e => setDesc(e.target.value)} placeholder="What does this group do?" className="field-input" />
        </div>

        <div>
          <label className="field-label">Color</label>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
            {PRESET_COLORS.map(c => (
              <button key={c} type="button" onClick={() => setColor(c)}
                style={{
                  width: 26, height: 26, borderRadius: '50%', background: c, border: 'none',
                  cursor: 'pointer', outline: color === c ? `2px solid ${c}` : '2px solid transparent',
                  outlineOffset: 2, transition: 'outline 0.1s',
                }}
              />
            ))}
          </div>
        </div>

        <div className="flex gap-2 pt-1">
          <button type="button" onClick={onClose} className="modal-btn-cancel">Cancel</button>
          <button type="button" onClick={handleSave} disabled={saving} className="modal-btn-save">
            {saving && <span className="btn-spinner" />}
            {saving ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Group'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

// ── DeleteConfirm ──────────────────────────────────────────────────────────────

function DeleteConfirm({ group, onConfirm, onCancel }) {
  const [deleting, setDeleting] = useState(false)

  async function handleDelete() {
    setDeleting(true)
    try {
      await api.delete(`/groups/${group.id}`)
      onConfirm()
    } catch { /* silent */ } finally { setDeleting(false) }
  }

  return (
    <Modal title="Delete Group" onClose={onCancel}>
      <div className="space-y-4">
        <p style={{ fontSize: 14, color: 'var(--t2)', lineHeight: 1.6 }}>
          Delete <strong>{group.name}</strong>? This will remove all memberships. This action cannot be undone.
        </p>
        <div className="flex gap-2 pt-1">
          <button type="button" onClick={onCancel} className="modal-btn-cancel">Cancel</button>
          <button type="button" onClick={handleDelete} disabled={deleting}
            className="modal-btn-save" style={{ background: '#ef4444', borderColor: '#ef4444' }}>
            {deleting && <span className="btn-spinner" />}
            {deleting ? 'Deleting…' : 'Delete Group'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

// ── Page ───────────────────────────────────────────────────────────────────────

export default function Groups() {
  const navigate = useNavigate()
  const [groups,  setGroups]  = useState([])
  const [loading, setLoading] = useState(true)
  const [search,  setSearch]  = useState('')
  const [sortCol, setSortCol] = useState('name')
  const [sortDir, setSortDir] = useState('asc')
  const [addOpen,  setAddOpen]  = useState(false)
  const [editGroup,  setEditGroup]  = useState(null)
  const [deleteGroup, setDeleteGroup] = useState(null)

  async function fetchGroups() {
    try {
      const { data } = await api.get('/groups')
      setGroups(data.groups)
    } catch { /* silent */ } finally { setLoading(false) }
  }

  useEffect(() => { fetchGroups() }, [])

  function toggleSort(col) {
    if (sortCol === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortCol(col); setSortDir('asc') }
  }

  const sortedFiltered = useMemo(() => {
    const q = search.toLowerCase()
    let rows = groups.filter(g =>
      !q || g.name.toLowerCase().includes(q) || g.description?.toLowerCase().includes(q)
    )
    if (sortCol) {
      rows = [...rows].sort((a, b) => {
        let va = '', vb = ''
        if (sortCol === 'name')    { va = a.name ?? ''; vb = b.name ?? '' }
        if (sortCol === 'members') { return sortDir === 'asc' ? (a.member_count ?? 0) - (b.member_count ?? 0) : (b.member_count ?? 0) - (a.member_count ?? 0) }
        if (sortCol === 'created') { va = a.created_at ?? ''; vb = b.created_at ?? '' }
        return sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va)
      })
    }
    return rows
  }, [groups, search, sortCol, sortDir])

  const thClass = 'px-4 py-3 text-left text-[10px] uppercase tracking-widest font-medium'
  const thStyle = { color: 'var(--t4)', userSelect: 'none' }
  const thSort  = { ...thStyle, cursor: 'pointer' }

  return (
    <div className="p-6 animate-fade-in">

      {/* ── Page header ── */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-lg font-semibold" style={{ color: 'var(--t1)' }}>Groups</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--t3)' }}>
            {groups.length} group{groups.length !== 1 ? 's' : ''}
          </p>
        </div>
        <button onClick={() => setAddOpen(true)} className="flex items-center gap-1.5 btn btn-primary">
          <Plus size={14} /> New Group
        </button>
      </div>

      {/* ── Search + count ── */}
      <div className="flex items-center gap-3 mb-3">
        <div className="relative flex-1 max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--t4)' }} />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="field-input with-icon"
            placeholder="Search groups…"
          />
        </div>
        {search && (
          <button onClick={() => setSearch('')}
            style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border-input)', background: 'none', color: 'var(--t4)', cursor: 'pointer', fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}>
            <X size={11} /> Clear
          </button>
        )}
        <span className="text-xs font-mono ml-auto shrink-0" style={{ color: 'var(--t5)' }}>
          {sortedFiltered.length} group{sortedFiltered.length !== 1 ? 's' : ''}
        </span>
      </div>

      {/* ── Table ── */}
      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border)' }}>
              <th className={thClass} style={thSort} onClick={() => toggleSort('name')}>
                <span className="inline-flex items-center">
                  Group <SortIcon col="name" sortCol={sortCol} sortDir={sortDir} />
                </span>
              </th>
              <th className={thClass} style={thStyle}>Description</th>
              <th className={thClass} style={thSort} onClick={() => toggleSort('members')}>
                <span className="inline-flex items-center">
                  Members <SortIcon col="members" sortCol={sortCol} sortDir={sortDir} />
                </span>
              </th>
              <th className={thClass} style={thSort} onClick={() => toggleSort('created')}>
                <span className="inline-flex items-center">
                  Created <SortIcon col="created" sortCol={sortCol} sortDir={sortDir} />
                </span>
              </th>
              <th className={thClass} style={{ ...thStyle, textAlign: 'center' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={5} style={{ padding: 48, textAlign: 'center', color: 'var(--t4)', fontSize: 13 }}>Loading…</td></tr>
            ) : sortedFiltered.length === 0 ? (
              <tr><td colSpan={5} style={{ padding: 48, textAlign: 'center' }}>
                <UsersRound size={28} style={{ color: 'var(--t5)', margin: '0 auto 8px' }} />
                <p style={{ fontSize: 13, color: 'var(--t4)' }}>No groups found</p>
              </td></tr>
            ) : sortedFiltered.map((g, i) => (
              <tr key={g.id}
                style={{
                  borderBottom: i < sortedFiltered.length - 1 ? '1px solid var(--border)' : 'none',
                  cursor: 'pointer', transition: 'background 0.1s',
                }}
                onClick={() => navigate(`/groups/${g.id}`)}
                onMouseEnter={e => { e.currentTarget.style.background = 'var(--bg-hover)' }}
                onMouseLeave={e => { e.currentTarget.style.background = 'transparent' }}
              >
                {/* Group name + color */}
                <td className="px-4 py-3">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ width: 10, height: 10, borderRadius: '50%', background: g.color, flexShrink: 0 }} />
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--t1)' }}>{g.name}</span>
                  </div>
                </td>

                {/* Description */}
                <td className="px-4 py-3">
                  <span style={{ fontSize: 12, color: 'var(--t4)' }}>{g.description || '—'}</span>
                </td>

                {/* Members */}
                <td className="px-4 py-3">
                  <span style={{ fontSize: 13, color: 'var(--t2)', fontVariantNumeric: 'tabular-nums' }}>
                    {g.member_count ?? 0}
                  </span>
                </td>

                {/* Created */}
                <td className="px-4 py-3">
                  <span style={{ fontSize: 12, color: 'var(--t4)', fontFamily: 'monospace' }}>
                    {g.created_at ? new Date(g.created_at).toLocaleDateString() : '—'}
                  </span>
                </td>

                {/* Actions */}
                <td className="px-4 py-3" onClick={e => e.stopPropagation()}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2 }}>
                    <button title="Edit group" onClick={e => { e.stopPropagation(); setEditGroup(g) }}
                      style={{ padding: '4px 6px', borderRadius: 6, border: 'none', background: 'none', cursor: 'pointer', color: '#6b7280', transition: 'all 0.15s' }}
                      onMouseEnter={e => { e.currentTarget.style.color = '#16a34a'; e.currentTarget.style.background = 'rgba(22,163,74,0.08)' }}
                      onMouseLeave={e => { e.currentTarget.style.color = '#6b7280'; e.currentTarget.style.background = 'none' }}>
                      <Pencil size={14} />
                    </button>
                    <button title="Delete group" onClick={e => { e.stopPropagation(); setDeleteGroup(g) }}
                      style={{ padding: '4px 6px', borderRadius: 6, border: 'none', background: 'none', cursor: 'pointer', color: '#6b7280', transition: 'all 0.15s' }}
                      onMouseEnter={e => { e.currentTarget.style.color = '#ef4444'; e.currentTarget.style.background = 'rgba(239,68,68,0.08)' }}
                      onMouseLeave={e => { e.currentTarget.style.color = '#6b7280'; e.currentTarget.style.background = 'none' }}>
                      <Trash2 size={14} />
                    </button>
                    <ChevronRight size={14} style={{ color: 'var(--t5)', marginLeft: 2 }} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* ── Modals ── */}
      {addOpen && (
        <GroupModal onSave={() => { setAddOpen(false); fetchGroups() }} onClose={() => setAddOpen(false)} />
      )}
      {editGroup && (
        <GroupModal group={editGroup} onSave={() => { setEditGroup(null); fetchGroups() }} onClose={() => setEditGroup(null)} />
      )}
      {deleteGroup && (
        <DeleteConfirm
          group={deleteGroup}
          onConfirm={() => { setDeleteGroup(null); fetchGroups() }}
          onCancel={() => setDeleteGroup(null)}
        />
      )}
    </div>
  )
}
