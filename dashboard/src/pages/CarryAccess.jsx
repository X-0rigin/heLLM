import { useState, useEffect, useMemo, useRef } from 'react'
import { Clock, Plus, Search, X, AlertTriangle, Check } from 'lucide-react'
import api from '../lib/api'
import Button from '../components/ui/Button'
import Switch from '../components/ui/Switch'
import { Toast } from '../components/Controls'
import { formatCreated } from '../components/rules/ruleModel'
import { initials } from '../lib/violationView'

const SCOPES = [['all', 'Everyone'], ['groups', 'Selected groups'], ['users', 'Selected users']]
const SCOPE_HELP = {
  all: 'Every active member of the organisation can carry.',
  groups: 'Only members of the groups you pick. Everyone else sees carry as unavailable.',
  users: 'Only the individual members you pick.',
}
const SAFEGUARDS = [
  'The transcript is checked against all active rules before it leaves.',
  'A Block rule match stops the transfer; Redact rules mask the text in the copy.',
  'Every carry is recorded with source, destination and user.',
]
const GRID = 'minmax(0,1.6fr) 100px 130px minmax(0,1.4fr)'

// Canonical form of a configuration, for dirty detection.
function snapshot({ enabled, scope, groupIds, userIds }) {
  return JSON.stringify({
    enabled, scope,
    g: scope === 'groups' ? [...groupIds].sort((a, b) => a - b) : [],
    u: scope === 'users' ? [...userIds].sort((a, b) => a - b) : [],
  })
}

// Mirrors the server's resolution (backend/src/services/carry.js) so the table
// previews unsaved settings. After a save the server's answer replaces it.
function previewAccess(member, cfg, groupNames) {
  if (!cfg.enabled) return { enabled: false, reason: 'Carry is off for the organisation' }
  if (cfg.scope === 'all') return { enabled: true, reason: 'Enabled for everyone' }
  if (cfg.scope === 'groups') {
    const hit = (member.group_ids ?? []).filter(id => cfg.groupIds.has(id))
    return hit.length
      ? { enabled: true, reason: `In ${hit.map(id => groupNames.get(id)).filter(Boolean).join(', ')}` }
      : { enabled: false, reason: 'Not in a selected group' }
  }
  return cfg.userIds.has(member.id)
    ? { enabled: true, reason: 'Selected directly' }
    : { enabled: false, reason: 'Not a selected user' }
}

const SERVER_REASON = {
  org: () => 'Enabled for everyone',
  group: (m) => `In ${m.via_groups.join(', ')}`,
  user: () => 'Selected directly',
  disabled: () => 'Carry is off for the organisation',
  not_targeted: () => 'Not selected',
  default: () => 'Personal workspace default',
  personal: () => 'Personal workspace',
}

function Card({ label, title, sub, right, children }) {
  return (
    <section aria-label={label} className="ds-card" style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <h2 className="ds-card-title">{title}</h2>
          {sub && <p className="ds-caption" style={{ margin: 0, maxWidth: '46ch' }}>{sub}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  )
}

// Selected targets with remove buttons, and an "Add" menu of the rest.
function TargetPicker({ kind, options, selected, onChange }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])

  const noun = kind === 'groups' ? 'group' : 'user'
  const chosen = options.filter(o => selected.has(o.id))
  const needle = q.trim().toLowerCase()
  const available = options.filter(o => !selected.has(o.id) && (!needle || `${o.label} ${o.sub ?? ''}`.toLowerCase().includes(needle)))
  const set = (id, on) => { const n = new Set(selected); on ? n.add(id) : n.delete(id); onChange(n) }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, borderTop: '1px solid var(--ds-hairline)', paddingTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <span className="ds-label">Selected {noun}s</span>
        <div ref={ref} style={{ position: 'relative' }}>
          <Button className="sm" aria-haspopup="menu" aria-expanded={open} onClick={() => { setOpen(o => !o); setQ('') }}>
            <Plus size={14} aria-hidden="true" />Add {noun}
          </Button>
          {open && (
            <div className="ds-menu" role="menu" style={{ minWidth: 260, padding: 6 }}>
              <input autoFocus className="ds-input" style={{ height: 32, marginBottom: 4 }} placeholder={`Filter ${noun}s`} aria-label={`Filter ${noun}s`} value={q} onChange={e => setQ(e.target.value)} />
              <div style={{ maxHeight: 240, overflowY: 'auto' }}>
                {available.length === 0
                  ? <p className="ds-caption" style={{ margin: 0, padding: '8px 10px' }}>{options.length === selected.size ? `Every ${noun} is already selected.` : `No ${noun}s match.`}</p>
                  : available.map(o => (
                    <button key={o.id} type="button" role="menuitem" onClick={() => { set(o.id, true); setOpen(false) }} style={{ height: 'auto', padding: '6px 10px', display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                      <span>{o.label}</span>
                      {o.sub && <span style={{ fontSize: 11, color: 'var(--ds-text-3)', fontWeight: 400 }}>{o.sub}</span>}
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>
      </div>
      {chosen.length === 0 ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', border: '1px dashed var(--ds-control)', borderRadius: 8, fontSize: 12, color: 'var(--ds-text-3)', background: 'var(--ds-subtle)' }}>
          <AlertTriangle size={16} aria-hidden="true" style={{ flex: 'none', color: 'var(--ds-warn-bar)' }} />
          <span>No {noun}s selected yet. Nobody can carry until you add at least one.</span>
        </div>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column' }}>
          {chosen.map(o => (
            <li key={o.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: '1px solid var(--ds-hairline)' }}>
              {o.color && <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: o.color, flex: 'none' }} />}
              <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1, lineHeight: 1.3 }}>
                <span style={{ fontSize: 13, fontWeight: 500 }}>{o.label}</span>
                {o.sub && <span style={{ fontSize: 11, color: 'var(--ds-text-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{o.sub}</span>}
              </span>
              <button type="button" className="ds-ibtn" aria-label={`Remove ${o.label}`} onClick={() => set(o.id, false)}><X size={15} /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default function CarryAccess() {
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState(null)
  const [server, setServer] = useState(null) // last saved config from the API
  const [enabled, setEnabled] = useState(false)
  const [scope, setScope] = useState('all')
  const [groupIds, setGroupIds] = useState(new Set())
  const [userIds, setUserIds] = useState(new Set())
  const [groups, setGroups] = useState([])
  const [users, setUsers] = useState([])
  const [query, setQuery] = useState('')
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState(null)

  const notify = (message, type = 'success') => { setToast({ message, type }); setTimeout(() => setToast(null), 3000) }

  const apply = (data) => {
    setServer(data)
    setEnabled(data.enabled)
    setScope(data.scope)
    setGroupIds(new Set(data.targets.groups.map(g => g.id)))
    setUserIds(new Set(data.targets.users.map(u => u.id)))
  }

  useEffect(() => {
    Promise.all([api.get('/carry-access'), api.get('/groups'), api.get('/users')])
      .then(([cfg, g, u]) => {
        apply(cfg.data)
        setGroups(g.data.groups ?? [])
        setUsers((u.data.users ?? []).filter(x => x.status !== 'inactive'))
      })
      .catch(() => setLoadError('Could not load carry settings.'))
      .finally(() => setLoaded(true))
  }, [])

  const current = { enabled, scope, groupIds, userIds }
  const saved = server && {
    enabled: server.enabled, scope: server.scope,
    groupIds: new Set(server.targets.groups.map(g => g.id)), userIds: new Set(server.targets.users.map(u => u.id)),
  }
  const dirty = !!server && snapshot(current) !== snapshot(saved)

  const groupNames = useMemo(() => new Map(groups.map(g => [g.id, g.name])), [groups])
  const members = useMemo(() => (server?.resolved ?? []).map(m => {
    const access = dirty ? previewAccess(m, current, groupNames) : { enabled: m.enabled, reason: (SERVER_REASON[m.source] ?? (() => m.source))(m) }
    return { ...m, ...access }
  }), [server, dirty, enabled, scope, groupIds, userIds, groupNames]) // eslint-disable-line react-hooks/exhaustive-deps

  const needle = query.trim().toLowerCase()
  const shown = needle ? members.filter(m => `${m.name ?? ''} ${m.email}`.toLowerCase().includes(needle)) : members
  const canCount = members.filter(m => m.enabled).length

  function discard() { apply(server) }

  async function save() {
    setSaving(true)
    try {
      const { data } = await api.put('/carry-access', {
        enabled, scope,
        group_ids: scope === 'groups' ? [...groupIds] : [],
        user_ids: scope === 'users' ? [...userIds] : [],
      })
      apply(data)
      notify('Carry settings saved')
    } catch (err) {
      notify(err.response?.data?.error || 'Could not save carry settings.', 'error')
    } finally {
      setSaving(false)
    }
  }

  if (!loaded) return <div className="ds-content"><p className="ds-caption">Loading…</p></div>
  if (loadError) return <div className="ds-content"><p role="alert" style={{ color: 'var(--ds-block-fg)' }}>{loadError}</p></div>

  const by = server.updated_by ? (server.updated_by.email || server.updated_by.name) : null

  return (
    <div className="ds-content">
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: '-0.01em' }}>Carry access</h1>
          <p className="ds-caption" style={{ margin: 0, fontSize: 13 }}>Who may carry a conversation from one AI tool into another. Every transfer is still checked against your rules first.</p>
        </div>
        <div className="ds-caption" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Clock size={14} aria-hidden="true" />
          <span>{server.updated_at ? `Last saved ${formatCreated(server.updated_at)}${by ? ` by ${by}` : ''}` : 'Not saved yet. Defaults apply.'}</span>
        </div>
      </div>

      <div className="ds-carry-grid">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>
          <Card label="Carry" title="Carry for this organisation"
            sub="Off blocks every transfer, whatever the scope below says. Transcripts that do pass are checked against all active rules before they leave the browser."
            right={<span style={{ marginTop: 2 }}><Switch checked={enabled} onChange={setEnabled} label="Carry enabled" /></span>}>
            <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, padding: '10px 12px', borderRadius: 8, background: enabled ? 'var(--ds-accent-soft)' : 'var(--ds-block-bg)', color: enabled ? 'var(--ds-accent)' : 'var(--ds-block-fg)' }}>
              <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: enabled ? 'var(--ds-ok)' : 'var(--ds-block-bar)' }} />
              <span style={{ fontWeight: 500 }}>{enabled ? 'Carry is on' : 'Carry is off. All transfers are blocked.'}</span>
            </div>
          </Card>

          <Card label="Who can carry" title="Who can carry" sub="Applies only while carry is on.">
            <div className="ds-seg-wide" role="radiogroup" aria-label="Who can carry">
              {SCOPES.map(([v, l]) => (
                <button key={v} type="button" role="radio" aria-checked={scope === v} className={`ds-seg${scope === v ? ' on' : ''}`} onClick={() => setScope(v)}>{l}</button>
              ))}
            </div>
            <span className="ds-caption">{SCOPE_HELP[scope]}</span>
            {scope === 'groups' && (
              <TargetPicker kind="groups" selected={groupIds} onChange={setGroupIds}
                options={groups.map(g => ({ id: g.id, label: g.name, sub: g.description || null, color: g.color }))} />
            )}
            {scope === 'users' && (
              <TargetPicker kind="users" selected={userIds} onChange={setUserIds}
                options={users.map(u => ({ id: u.id, label: u.name || u.email, sub: u.name ? u.email : null }))} />
            )}
          </Card>

          <Card label="Safeguards" title="On every transfer" sub="These always apply and cannot be switched off.">
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {SAFEGUARDS.map((s, i) => (
                <li key={s} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '9px 0', borderBottom: i < SAFEGUARDS.length - 1 ? '1px solid var(--ds-hairline)' : 0, fontSize: 13 }}>
                  <Check size={16} strokeWidth={2.2} aria-hidden="true" style={{ flex: 'none', marginTop: 2, color: 'var(--ds-ok)' }} />
                  <span>{s}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <section aria-label="Resolved access" className="ds-card" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '18px 22px 14px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <h2 className="ds-card-title">Who can carry right now</h2>
              <span className="ds-caption" aria-live="polite">{canCount} of {members.length} member{members.length === 1 ? '' : 's'} can carry{dirty ? ' once saved' : ''}</span>
            </div>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center', width: 220, maxWidth: '100%' }}>
              <Search size={16} aria-hidden="true" style={{ position: 'absolute', left: 11, color: 'var(--ds-text-4)' }} />
              <input type="search" className="ds-search" aria-label="Filter members" placeholder="Filter members" value={query} onChange={e => setQuery(e.target.value)}
                style={{ background: 'var(--ds-surface)', height: 34, paddingLeft: 34, paddingRight: 12 }} />
            </div>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <div role="table" aria-label="Members" style={{ minWidth: 640 }}>
              <div role="row" className="ds-label" style={{ display: 'grid', gridTemplateColumns: GRID, gap: 12, alignItems: 'center', padding: '8px 22px', borderTop: '1px solid var(--ds-hairline)', borderBottom: '1px solid var(--ds-hairline)', background: 'var(--ds-subtle)', letterSpacing: '0.06em' }}>
                {['Member', 'Role', 'Access', 'Reason'].map(h => <span key={h} role="columnheader">{h}</span>)}
              </div>
              {shown.length === 0 ? (
                <p className="ds-caption" style={{ padding: '24px 22px', margin: 0, textAlign: 'center' }}>{members.length ? 'No members match this filter.' : 'No members yet.'}</p>
              ) : shown.map(m => (
                <div key={m.id} role="row" className="ds-row" style={{ display: 'grid', gridTemplateColumns: GRID, gap: 12, alignItems: 'center', padding: '12px 22px', minHeight: 60, boxSizing: 'border-box', borderBottom: '1px solid var(--ds-hairline)', fontSize: 13 }}>
                  <span role="cell" style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <span aria-hidden="true" style={{ width: 30, height: 30, borderRadius: 999, background: 'var(--ds-muted)', color: 'var(--ds-text-2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 600, flex: 'none' }}>{initials(m.name || m.email)}</span>
                    <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, lineHeight: 1.3 }}>
                      <span style={{ fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.name || m.email}</span>
                      {m.name && <span style={{ fontSize: 11, color: 'var(--ds-text-3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.email}</span>}
                    </span>
                  </span>
                  <span role="cell" style={{ color: 'var(--ds-text-2)', textTransform: 'capitalize' }}>{m.role}</span>
                  <span role="cell">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, borderRadius: 6, padding: '3px 8px', background: m.enabled ? 'var(--ds-accent-soft)' : 'var(--ds-muted)', color: m.enabled ? 'var(--ds-accent)' : 'var(--ds-text-2)' }}>
                      <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 999, background: m.enabled ? 'var(--ds-ok)' : 'var(--ds-text-4)' }} />
                      {m.enabled ? 'Can carry' : 'Cannot carry'}
                    </span>
                  </span>
                  <span role="cell" style={{ color: 'var(--ds-text-3)', fontSize: 12 }}>{m.reason}</span>
                </div>
              ))}
            </div>
          </div>
          <p className="ds-caption" style={{ padding: '12px 22px', margin: 0 }}>This list updates as you change the settings and reflects what members will get once you save.</p>
        </section>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 16px', background: 'var(--ds-surface)', border: '1px solid var(--ds-border)', borderRadius: 12, flexWrap: 'wrap' }}>
        <span role="status" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: dirty ? 'var(--ds-warn-fg)' : 'var(--ds-text-3)' }}>
          <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: dirty ? 'var(--ds-warn-bar)' : 'var(--ds-ok)' }} />
          {dirty ? 'Unsaved changes' : 'All changes saved'}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {dirty && <Button onClick={discard} disabled={saving}>Discard</Button>}
          <Button variant="primary" onClick={save} disabled={!dirty || saving}>{saving ? 'Saving…' : 'Save changes'}</Button>
        </div>
      </div>

      {toast && <Toast message={toast.message} type={toast.type} />}
    </div>
  )
}
