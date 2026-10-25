import { useState, useEffect, useMemo } from 'react'
import { Clock, Check, X, Search } from 'lucide-react'
import api from '../lib/api'
import { Toggle, SegmentedPills, Toast, SectionHeading } from '../components/Controls'

// ── Helpers ────────────────────────────────────────────────────────────────────

const SCOPES = [
  { value: 'all',    label: 'Everyone' },
  { value: 'groups', label: 'Selected groups' },
  { value: 'users',  label: 'Selected users' },
]

const SOURCE_LABEL = {
  org:          'Enabled for everyone',
  group:        'Member of an allowed group',
  user:         'Allowed directly',
  disabled:     'Carry is off for the organisation',
  not_targeted: 'Not in the allowed list',
  default:      'Personal workspace default',
  personal:     'Personal workspace',
}

// Canonical string of a configuration, for dirty detection.
function snapshot(enabled, scope, groupIds, userIds) {
  return JSON.stringify({
    enabled, scope,
    g: scope === 'groups' ? [...groupIds].sort((a, b) => a - b) : [],
    u: scope === 'users'  ? [...userIds].sort((a, b) => a - b)  : [],
  })
}

function fmtUpdated(date) {
  if (!date) return null
  const s = Math.floor((Date.now() - new Date(date).getTime()) / 1000)
  if (s < 60)   return 'Saved just now'
  if (s < 3600) return `Saved ${Math.floor(s / 60)} min ago`
  if (s < 86400) return `Saved ${Math.floor(s / 3600)}h ago`
  return `Saved ${new Date(date).toLocaleDateString()}`
}

// Multi-select list with a filter box. `items` = [{ id, label, sub?, color? }].
function PickList({ items, selected, onToggle, placeholder, emptyText }) {
  const [q, setQ] = useState('')
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return needle ? items.filter(i => `${i.label} ${i.sub ?? ''}`.toLowerCase().includes(needle)) : items
  }, [items, q])

  return (
    <div className="rounded-lg" style={{ border: '1px solid var(--border-input)', background: 'var(--bg-input)' }}>
      <div className="flex items-center gap-2 px-3 py-2" style={{ borderBottom: '1px solid var(--border)' }}>
        <Search size={13} style={{ color: 'var(--t4)' }} />
        <input
          value={q} onChange={e => setQ(e.target.value)} placeholder={placeholder}
          className="flex-1 text-sm bg-transparent outline-none" style={{ color: 'var(--t1)' }}
        />
        <span className="text-[11px]" style={{ color: 'var(--t4)' }}>{selected.size} selected</span>
      </div>
      <div style={{ maxHeight: 260, overflowY: 'auto' }}>
        {shown.length === 0 && (
          <p className="text-xs px-3 py-4" style={{ color: 'var(--t4)' }}>{emptyText}</p>
        )}
        {shown.map(item => (
          <label key={item.id} className="flex items-center gap-3 px-3 py-2 cursor-pointer"
                 style={{ borderBottom: '1px solid var(--border-light, var(--border))' }}>
            <input type="checkbox" checked={selected.has(item.id)} onChange={() => onToggle(item.id)}
                   className="rounded cursor-pointer accent-blue-600" />
            {item.color && <span style={{ width: 8, height: 8, borderRadius: 4, background: item.color, flexShrink: 0 }} />}
            <span className="text-sm" style={{ color: 'var(--t1)' }}>{item.label}</span>
            {item.sub && <span className="text-[11px] truncate" style={{ color: 'var(--t4)' }}>{item.sub}</span>}
          </label>
        ))}
      </div>
    </div>
  )
}

function AccessBadge({ enabled }) {
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border"
      style={enabled
        ? { background: 'rgba(22,163,74,0.1)', color: '#16a34a', borderColor: 'rgba(22,163,74,0.25)' }
        : { background: 'rgba(107,114,128,0.1)', color: '#6b7280', borderColor: 'rgba(107,114,128,0.25)' }}
    >
      {enabled ? <Check size={11} /> : <X size={11} />}
      {enabled ? 'Can carry' : 'No access'}
    </span>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function CarryAccess() {
  const [loaded,   setLoaded]   = useState(false)
  const [saving,   setSaving]   = useState(false)
  const [toast,    setToast]    = useState(null)
  const [saved,    setSaved]    = useState(null)   // last saved { enabled, scope, groupIds, userIds }

  const [enabled,  setEnabled]  = useState(false)
  const [scope,    setScope]    = useState('all')
  const [groupIds, setGroupIds] = useState(new Set())
  const [userIds,  setUserIds]  = useState(new Set())

  const [groups,   setGroups]   = useState([])
  const [users,    setUsers]    = useState([])
  const [resolved, setResolved] = useState([])
  const [meta,     setMeta]     = useState({ updated_at: null, updated_by: null })

  const showToast = (message, type = 'success') => {
    setToast({ message, type })
    setTimeout(() => setToast(null), 2500)
  }

  const applyConfig = (data) => {
    setEnabled(data.enabled)
    setScope(data.scope)
    setGroupIds(new Set(data.targets.groups.map(g => g.id)))
    setUserIds(new Set(data.targets.users.map(u => u.id)))
    setResolved(data.resolved)
    setMeta({ updated_at: data.updated_at, updated_by: data.updated_by })
    setSaved(snapshot(data.enabled, data.scope, data.targets.groups.map(g => g.id), data.targets.users.map(u => u.id)))
  }

  // The page is dirty only when the current selection differs from what was
  // last saved; re-clicking the active scope or re-toggling back is not a change.
  const dirty = saved !== null && snapshot(enabled, scope, [...groupIds], [...userIds]) !== saved

  useEffect(() => {
    Promise.all([api.get('/carry-access'), api.get('/groups'), api.get('/users')])
      .then(([cfg, g, u]) => {
        applyConfig(cfg.data)
        setGroups(g.data.groups ?? [])
        setUsers((u.data.users ?? []).filter(x => x.status !== 'inactive'))
      })
      .catch(() => showToast('Failed to load Carry access', 'error'))
      .finally(() => setLoaded(true))
  }, [])

  const toggleIn = (set, setter) => (id) => {
    const next = new Set(set)
    next.has(id) ? next.delete(id) : next.add(id)
    setter(next)
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const { data } = await api.put('/carry-access', {
        enabled, scope,
        group_ids: scope === 'groups' ? [...groupIds] : [],
        user_ids:  scope === 'users'  ? [...userIds]  : [],
      })
      applyConfig(data)
      showToast('Carry access saved')
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to save Carry access', 'error')
    } finally {
      setSaving(false)
    }
  }

  if (!loaded) {
    return (
      <div className="p-6 flex items-center justify-center" style={{ minHeight: 300 }}>
        <div className="btn-spinner" style={{ width: 20, height: 20, border: '2px solid var(--border)', borderTopColor: 'var(--accent)' }} />
      </div>
    )
  }

  const savedLabel = fmtUpdated(meta.updated_at)
  const allowedCount = resolved.filter(r => r.enabled).length

  return (
    <div className="p-6 pb-0 animate-fade-in flex flex-col">

      {/* Page header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-lg font-semibold" style={{ color: 'var(--t1)' }}>Carry access</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--t3)' }}>
            Who may carry a conversation from one AI tool into another
          </p>
        </div>
        {savedLabel && (
          <div className="flex items-center gap-1.5 text-xs" style={{ color: '#94a3b8' }}>
            <Clock size={12} />
            {savedLabel}{meta.updated_by?.email ? ` by ${meta.updated_by.email}` : ''}
          </div>
        )}
      </div>

      <div className="grid gap-6 mb-6" style={{ gridTemplateColumns: '2fr 3fr', alignItems: 'start' }}>

        {/* ── Left: configuration ── */}
        <div className="space-y-6">
          <div className="card p-6">
            <SectionHeading>Organisation</SectionHeading>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold mb-1" style={{ color: 'var(--t1)' }}>Carry enabled</p>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--t4)' }}>
                  Off blocks every transfer for this organisation. Transcripts are still checked
                  against your rules before they leave.
                </p>
              </div>
              <Toggle checked={enabled} onChange={setEnabled} />
            </div>
          </div>

          <div className="card p-6" style={{ opacity: enabled ? 1 : 0.55 }}>
            <SectionHeading>Scope</SectionHeading>
            <SegmentedPills options={SCOPES} value={scope} onChange={setScope} />

            {scope === 'groups' && (
              <div className="mt-5">
                <PickList
                  items={groups.map(g => ({ id: g.id, label: g.name, sub: g.description, color: g.color }))}
                  selected={groupIds} onToggle={toggleIn(groupIds, setGroupIds)}
                  placeholder="Filter groups" emptyText="No groups yet. Create groups under Groups."
                />
              </div>
            )}
            {scope === 'users' && (
              <div className="mt-5">
                <PickList
                  items={users.map(u => ({ id: u.id, label: u.name || u.email, sub: u.name ? u.email : null }))}
                  selected={userIds} onToggle={toggleIn(userIds, setUserIds)}
                  placeholder="Filter users" emptyText="No users yet."
                />
              </div>
            )}
            {scope === 'all' && (
              <p className="text-[11px] mt-3" style={{ color: 'var(--t4)' }}>
                Every active member of the organisation can carry.
              </p>
            )}
          </div>
        </div>

        {/* ── Right: who has access and why ── */}
        <div className="card p-6">
          <SectionHeading>
            Resolved access · {allowedCount} of {resolved.length} members
          </SectionHeading>
          {dirty && (
            <p className="text-[11px] mb-3" style={{ color: 'var(--t4)' }}>
              Showing the last saved configuration. Save to refresh this table.
            </p>
          )}
          <div style={{ overflowX: 'auto' }}>
            <table className="w-full" style={{ borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)' }}>
                  {['Member', 'Role', 'Access', 'Why'].map(h => (
                    <th key={h} className="px-3 py-2 text-left text-[11px] uppercase tracking-widest font-medium"
                        style={{ color: 'var(--t4)' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {resolved.map(r => (
                  <tr key={r.id} style={{ borderBottom: '1px solid var(--border-light, var(--border))' }}>
                    <td className="px-3 py-2.5">
                      <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--t1)', whiteSpace: 'nowrap' }}>{r.name || r.email}</p>
                      {r.name && <p style={{ fontSize: 11, color: 'var(--t4)' }}>{r.email}</p>}
                    </td>
                    <td className="px-3 py-2.5 text-xs capitalize" style={{ color: 'var(--t3)' }}>{r.role}</td>
                    <td className="px-3 py-2.5"><AccessBadge enabled={r.enabled} /></td>
                    <td className="px-3 py-2.5 text-xs" style={{ color: 'var(--t3)' }}>
                      {SOURCE_LABEL[r.source] ?? r.source}
                      {r.via_groups?.length > 0 && (
                        <span style={{ color: 'var(--t4)' }}> · {r.via_groups.join(', ')}</span>
                      )}
                    </td>
                  </tr>
                ))}
                {resolved.length === 0 && (
                  <tr><td colSpan={4} className="px-3 py-6 text-center text-xs" style={{ color: 'var(--t4)' }}>No members yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Save bar */}
      <div
        className="sticky bottom-0 -mx-6 px-6 py-3 z-20 transition-all"
        style={{
          background: 'var(--surface)', borderTop: '1px solid var(--border)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          opacity: dirty ? 1 : 0.6,
        }}
      >
        <span className="text-xs" style={{ color: 'var(--t4)' }}>
          {dirty ? 'Unsaved changes' : 'All changes saved'}
        </span>
        <button
          type="button" onClick={handleSave} disabled={!dirty || saving}
          className="px-5 py-2 rounded-lg text-sm font-semibold transition-all flex items-center gap-2 disabled:opacity-70"
          style={{ background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', cursor: dirty ? 'pointer' : 'default' }}
        >
          {saving && <div className="btn-spinner" style={{ width: 14, height: 14, border: '2px solid rgba(255,255,255,0.4)', borderTopColor: '#fff' }} />}
          {saving ? 'Saving…' : 'Save Changes'}
        </button>
      </div>

      {toast && <Toast message={toast.message} type={toast.type} />}
    </div>
  )
}
