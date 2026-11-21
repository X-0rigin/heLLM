import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, Search, Pencil, MoreHorizontal, Globe, Users, User, X } from 'lucide-react'
import api from '../lib/api'
import Button from '../components/ui/Button'
import Switch from '../components/ui/Switch'
import Dialog from '../components/ui/Dialog'
import ActionChip from '../components/overview/ActionChip'
import { Toast } from '../components/Controls'
import RuleDialog from '../components/rules/RuleDialog'
import ScopeTargetSelect from '../components/rules/ScopeTargetSelect'
import { TYPE_LABEL, NOTIFY_LABEL, ruleName, ruleDetail, scopeText, formatCreated } from '../components/rules/ruleModel'

const PAGE_SIZE = 25
const GRID = '36px minmax(0,2.2fr) 110px 100px minmax(120px,1fr) 130px 110px 110px 72px'
const BASE_TABS = ['pii', 'keyword', 'file']
const ACTION_OPTIONS = [['', 'All actions'], ['hard_block', 'Block'], ['warn', 'Warn'], ['redact', 'Redact'], ['silent_log', 'Log']]
const SCOPE_OPTIONS = [['', 'All scopes'], ['org', 'Everyone'], ['group', 'Groups'], ['user', 'Users']]
const SCOPE_ICON = { org: Globe, group: Users, user: User }

function TypeChip({ type }) {
  return (
    <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--ds-text-2)', background: 'var(--ds-muted)', borderRadius: 6, padding: '3px 8px', justifySelf: 'start', whiteSpace: 'nowrap' }}>
      {TYPE_LABEL[type] || type}
    </span>
  )
}

function RowMenu({ rule, onToggle, onDelete }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" className="ds-ibtn" aria-label={`More actions for ${ruleName(rule)}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <MoreHorizontal size={16} />
      </button>
      {open && (
        <div className="ds-menu" role="menu">
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onToggle() }}>{rule.enabled ? 'Pause rule' : 'Resume rule'}</button>
          <button type="button" role="menuitem" className="danger" onClick={() => { setOpen(false); onDelete() }}>Delete rule</button>
        </div>
      )}
    </div>
  )
}

function ConfirmDelete({ count, label, onClose, onConfirm }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  async function go() {
    setBusy(true); setError(null)
    try { await onConfirm(); onClose() } catch (e) { setError(e.response?.data?.error || 'Could not delete.'); setBusy(false) }
  }
  return (
    <Dialog title={count === 1 ? 'Delete rule' : `Delete ${count} rules`} width={440} onClose={onClose}
      footer={<><span />
        <div style={{ display: 'flex', gap: 8 }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button className="danger" onClick={go} disabled={busy}>{busy ? 'Deleting…' : 'Delete'}</Button>
        </div></>}>
      <p style={{ margin: 0, fontSize: 14, color: 'var(--ds-text-2)' }}>
        {count === 1 ? <><strong style={{ color: 'var(--ds-ink)' }}>{label}</strong> stops being enforced</> : 'These rules stop being enforced'} in every connected browser within a minute. This cannot be undone.
      </p>
      {error && <p className="ds-error" role="alert" style={{ marginTop: 12 }}>{error}</p>}
    </Dialog>
  )
}

function ChangeScope({ ids, onClose, onDone }) {
  const [scope, setScope] = useState('org')
  const [scopeId, setScopeId] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  async function go() {
    if (scope !== 'org' && !scopeId) { setError(`Choose a ${scope}.`); return }
    setBusy(true); setError(null)
    try {
      const { data } = await api.patch('/rules/bulk', { ids, scope, scope_id: scope === 'org' ? null : scopeId })
      onDone(`${data.updated} rule${data.updated === 1 ? '' : 's'} updated`)
      onClose()
    } catch (e) {
      const d = e.response?.data
      setError(d?.conflicts?.length ? `${d.error} Conflicting: ${d.conflicts.map(c => c.keyword ?? c).join(', ')}.` : d?.error || 'Could not change scope.')
      setBusy(false)
    }
  }
  return (
    <Dialog title="Change scope" helper={`Moves ${ids.length} rule${ids.length === 1 ? '' : 's'} to a new audience.`} width={480} onClose={onClose}
      footer={<><span />
        <div style={{ display: 'flex', gap: 8 }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={go} disabled={busy}>{busy ? 'Saving…' : 'Apply'}</Button>
        </div></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span className="ds-label">Applies to</span>
        <div className="ds-seg-wide" role="radiogroup" aria-label="Applies to">
          {[['org', 'Everyone'], ['group', 'Group'], ['user', 'User']].map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={scope === v} className={`ds-seg${scope === v ? ' on' : ''}`} onClick={() => { setScope(v); setScopeId(null) }}>{l}</button>
          ))}
        </div>
        {scope !== 'org' && <ScopeTargetSelect id="bulk-scope-target" scope={scope} value={scopeId} onChange={setScopeId} invalid={!!error} />}
        {error && <span className="ds-error" role="alert">{error}</span>}
      </div>
    </Dialog>
  )
}

export default function Rules() {
  const [params, setParams] = useSearchParams()
  const [rules, setRules] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [tab, setTab] = useState('')
  const [query, setQuery] = useState('')
  const [actionFilter, setActionFilter] = useState('')
  const [scopeFilter, setScopeFilter] = useState('')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState(new Set())
  const [dialog, setDialog] = useState(null) // {kind:'new'} | {kind:'edit', rule} | {kind:'delete', ids, label} | {kind:'scope', ids}
  const [toast, setToast] = useState(null)
  const [busyIds, setBusyIds] = useState(new Set())
  const masterRef = useRef(null)

  const notify = useCallback((message, type = 'success') => {
    setToast({ message, type })
    setTimeout(() => setToast(null), 3000)
  }, [])

  const load = useCallback(() => {
    return api.get('/rules')
      .then(r => { setRules(r.data.rules); setLoadError(null) })
      .catch(() => setLoadError('Could not load rules.'))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  // /rules?new=1 (from the Overview) opens the dialog once, then the param goes.
  useEffect(() => {
    if (params.get('new') === '1') {
      setDialog({ kind: 'new' })
      params.delete('new')
      setParams(params, { replace: true })
    }
  }, [params, setParams])

  // /rules?rule=N (from a violation) opens that rule for editing once loaded.
  useEffect(() => {
    const id = Number(params.get('rule'))
    if (!id || loading) return
    const r = rules.find(x => x.id === id)
    if (r) setDialog({ kind: 'edit', rule: r })
    else notify('That rule no longer exists.', 'error')
    params.delete('rule')
    setParams(params, { replace: true })
  }, [params, setParams, rules, loading, notify])

  const tabs = useMemo(() => {
    const present = new Set(rules.map(r => r.rule_type))
    const list = [...BASE_TABS, ...['code', 'regex'].filter(t => present.has(t))]
    return [['', 'All', rules.length], ...list.map(t => [t, TYPE_LABEL[t], rules.filter(r => r.rule_type === t).length])]
  }, [rules])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rules
      .filter(r => !tab || r.rule_type === tab)
      .filter(r => !actionFilter || r.action === actionFilter)
      .filter(r => !scopeFilter || (r.scope || 'org') === scopeFilter)
      .filter(r => !q || [ruleName(r), r.keyword, r.label, r.note, scopeText(r)].some(v => v && String(v).toLowerCase().includes(q)))
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at) || b.id - a.id)
  }, [rules, tab, query, actionFilter, scopeFilter])

  useEffect(() => { setPage(0); setSelected(new Set()) }, [tab, query, actionFilter, scopeFilter])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount - 1)
  const visible = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE)
  const activeCount = rules.filter(r => r.enabled).length

  const visibleIds = visible.map(r => r.id)
  const allChecked = visibleIds.length > 0 && visibleIds.every(id => selected.has(id))
  const someChecked = !allChecked && visibleIds.some(id => selected.has(id))
  useEffect(() => { if (masterRef.current) masterRef.current.indeterminate = someChecked }, [someChecked])

  const toggleRow = (id) => setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  const toggleAll = () => setSelected(allChecked ? new Set() : new Set(visibleIds))
  const selectedIds = [...selected]
  const selectedRules = rules.filter(r => selected.has(r.id))

  async function setEnabled(ids, enabled) {
    setBusyIds(prev => new Set([...prev, ...ids]))
    setRules(prev => prev.map(r => ids.includes(r.id) ? { ...r, enabled } : r))
    try {
      if (ids.length === 1) await api.patch(`/rules/${ids[0]}`, { enabled })
      else await api.patch('/rules/bulk', { ids, enabled })
      notify(ids.length === 1 ? (enabled ? 'Rule resumed' : 'Rule paused') : `${ids.length} rules ${enabled ? 'resumed' : 'paused'}`)
    } catch (e) {
      notify(e.response?.data?.error || 'Could not update the rule.', 'error')
    } finally {
      setBusyIds(prev => { const n = new Set(prev); ids.forEach(id => n.delete(id)); return n })
      load()
    }
  }

  async function remove(ids) {
    if (ids.length === 1) await api.delete(`/rules/${ids[0]}`)
    else await api.delete('/rules/bulk', { data: { ids } })
    setSelected(prev => { const n = new Set(prev); ids.forEach(id => n.delete(id)); return n })
    notify(ids.length === 1 ? 'Rule deleted' : `${ids.length} rules deleted`)
    await load()
  }

  const existingFor = (rule) => rules.filter(r => !rule || r.id !== rule.id).map(r => r.keyword.toLowerCase())
  const anyFilter = tab || query || actionFilter || scopeFilter

  return (
    <div className="ds-content" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600, letterSpacing: '-0.01em' }}>Rules</h1>
          <p className="ds-caption" style={{ margin: '6px 0 0', fontSize: 14 }}>
            {loading ? 'Loading…' : `${rules.length} rule${rules.length === 1 ? '' : 's'}, ${activeCount} active. Changes reach every connected browser within a minute.`}
          </p>
        </div>
        <Button variant="primary" onClick={() => setDialog({ kind: 'new' })}><Plus size={15} />New rule</Button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div className="ds-seg-group" role="tablist" aria-label="Rule type">
          {tabs.map(([v, l, n]) => (
            <button key={v || 'all'} type="button" role="tab" aria-selected={tab === v} className={`ds-tab${tab === v ? ' on' : ''}`} onClick={() => setTab(v)}>
              {l}<span className="ds-num" style={{ fontSize: 12, color: 'var(--ds-text-4)' }}>{n}</span>
            </button>
          ))}
        </div>
        <div style={{ flex: 1 }} />
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', width: 260, maxWidth: '100%' }}>
          <Search size={15} aria-hidden="true" style={{ position: 'absolute', left: 12, color: 'var(--ds-text-4)' }} />
          <input className="ds-search" style={{ paddingRight: 12, background: 'var(--ds-surface)' }} placeholder="Filter rules" aria-label="Filter rules" value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        <select className="ds-select" aria-label="Action" value={actionFilter} onChange={e => setActionFilter(e.target.value)}>
          {ACTION_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select className="ds-select" aria-label="Scope" value={scopeFilter} onChange={e => setScopeFilter(e.target.value)}>
          {SCOPE_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>

      <div className="ds-card" style={{ overflow: 'hidden' }}>
        {selected.size > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 12px 0 18px', height: 52, background: 'var(--ds-accent-soft)', borderBottom: '1px solid var(--ds-hairline)', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, fontWeight: 600, marginRight: 8 }}>{selected.size} rule{selected.size === 1 ? '' : 's'} selected</span>
            <Button className="sm" onClick={() => setEnabled(selectedIds, false)} disabled={selectedRules.every(r => !r.enabled)}>Pause</Button>
            <Button className="sm" onClick={() => setEnabled(selectedIds, true)} disabled={selectedRules.every(r => r.enabled)}>Resume</Button>
            <Button className="sm" onClick={() => setDialog({ kind: 'scope', ids: selectedIds })}>Change scope</Button>
            <Button className="sm danger" onClick={() => setDialog({ kind: 'delete', ids: selectedIds })}>Delete</Button>
            <div style={{ flex: 1 }} />
            <button type="button" className="ds-ibtn" aria-label="Clear selection" onClick={() => setSelected(new Set())}><X size={16} /></button>
          </div>
        )}
        <div style={{ overflowX: 'auto' }}>
          <div role="table" aria-label="Rules" style={{ minWidth: 1040 }}>
            <div role="row" style={{ display: 'grid', gridTemplateColumns: GRID, alignItems: 'center', height: 40, padding: '0 12px 0 18px', borderBottom: '1px solid var(--ds-hairline)', background: 'var(--ds-subtle)' }}>
              <span role="columnheader"><input ref={masterRef} type="checkbox" className="ds-check" aria-label="Select all rules on this page" checked={allChecked} onChange={toggleAll} /></span>
              {['Rule', 'Type', 'Action', 'Applies to', 'Notify', 'Status', 'Created'].map(h => (
                <span key={h} role="columnheader" className="ds-label">{h}</span>
              ))}
              <span role="columnheader" className="ds-sr-only">Actions</span>
            </div>

            {loading ? (
              <div className="ds-caption" style={{ padding: 32, textAlign: 'center' }}>Loading rules…</div>
            ) : loadError ? (
              <div role="alert" style={{ padding: 32, textAlign: 'center', color: 'var(--ds-block-fg)', fontSize: 13 }}>{loadError}</div>
            ) : visible.length === 0 ? (
              <div style={{ padding: '40px 24px', textAlign: 'center' }}>
                <p style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{anyFilter ? 'No rules match these filters' : 'No rules yet'}</p>
                <p className="ds-caption" style={{ margin: '6px 0 0' }}>{anyFilter ? 'Try a different type, action or scope.' : 'Create a rule to start protecting prompts.'}</p>
              </div>
            ) : visible.map(r => {
              const isSel = selected.has(r.id)
              const ScopeIcon = SCOPE_ICON[r.scope || 'org'] || Globe
              const name = ruleName(r)
              return (
                <div key={r.id} role="row" className="ds-row" style={{ display: 'grid', gridTemplateColumns: GRID, alignItems: 'center', minHeight: 56, padding: '0 12px 0 18px', borderBottom: '1px solid var(--ds-hairline)', background: isSel ? '#F7FBF8' : undefined }}>
                  <span role="cell"><input type="checkbox" className="ds-check" aria-label={`Select ${name}`} checked={isSel} onChange={() => toggleRow(r.id)} /></span>
                  <span role="cell" style={{ minWidth: 0, paddingRight: 16, display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span style={{ fontSize: 14, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={name}>{name}</span>
                    <span className="ds-mono" style={{ fontSize: 11, color: 'var(--ds-text-4)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={ruleDetail(r)}>{ruleDetail(r)}</span>
                  </span>
                  <span role="cell"><TypeChip type={r.rule_type} /></span>
                  <span role="cell"><ActionChip action={r.action} /></span>
                  <span role="cell" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--ds-text-2)', minWidth: 0, paddingRight: 8 }}>
                    <ScopeIcon size={14} aria-hidden="true" style={{ flex: 'none', color: 'var(--ds-text-4)' }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{scopeText(r)}</span>
                  </span>
                  <span role="cell" style={{ fontSize: 13, color: r.notify && r.notify !== 'none' ? 'var(--ds-text-2)' : 'var(--ds-text-4)' }}>{NOTIFY_LABEL[r.notify] || 'None'}</span>
                  <span role="cell" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Switch checked={!!r.enabled} disabled={busyIds.has(r.id)} label={`${name} active`} onChange={v => setEnabled([r.id], v)} />
                    <span style={{ fontSize: 13, color: r.enabled ? 'var(--ds-ink)' : 'var(--ds-text-4)' }}>{r.enabled ? 'Active' : 'Paused'}</span>
                  </span>
                  <span role="cell" className="ds-num" style={{ fontSize: 13, color: 'var(--ds-text-3)' }}>{formatCreated(r.created_at)}</span>
                  <span role="cell" style={{ display: 'flex', justifyContent: 'flex-end', gap: 2 }}>
                    <button type="button" className="ds-ibtn" aria-label={`Edit ${name}`} onClick={() => setDialog({ kind: 'edit', rule: r })}><Pencil size={15} /></button>
                    <RowMenu rule={r} onToggle={() => setEnabled([r.id], !r.enabled)} onDelete={() => setDialog({ kind: 'delete', ids: [r.id], label: name })} />
                  </span>
                </div>
              )
            })}
          </div>
        </div>
        {!loading && filtered.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 18px' }}>
            <span className="ds-caption">Showing {visible.length} of {filtered.length} rule{filtered.length === 1 ? '' : 's'}</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button className="sm" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>Previous</Button>
              <Button className="sm" disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)}>Next</Button>
            </div>
          </div>
        )}
      </div>

      {dialog?.kind === 'new' && (
        <RuleDialog onClose={() => setDialog(null)} onSaved={m => { notify(m); load() }} existingKeywords={existingFor(null)}
          onEditExisting={id => { const r = rules.find(x => x.id === id); setDialog(r ? { kind: 'edit', rule: r } : null) }} />
      )}
      {dialog?.kind === 'edit' && (
        <RuleDialog key={dialog.rule.id} rule={dialog.rule} onClose={() => setDialog(null)} onSaved={m => { notify(m); load() }} existingKeywords={existingFor(dialog.rule)}
          onEditExisting={id => { const r = rules.find(x => x.id === id); setDialog(r ? { kind: 'edit', rule: r } : null) }} />
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmDelete count={dialog.ids.length} label={dialog.label} onClose={() => setDialog(null)} onConfirm={() => remove(dialog.ids)} />
      )}
      {dialog?.kind === 'scope' && (
        <ChangeScope ids={dialog.ids} onClose={() => setDialog(null)} onDone={m => { notify(m); setSelected(new Set()); load() }} />
      )}
      {toast && <Toast message={toast.message} type={toast.type} />}
    </div>
  )
}
