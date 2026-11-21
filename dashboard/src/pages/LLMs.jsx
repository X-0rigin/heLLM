import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { Plus, Search, Pencil, MoreHorizontal, Info } from 'lucide-react'
import api from '../lib/api'
import Button from '../components/ui/Button'
import Dialog from '../components/ui/Dialog'
import { Toast } from '../components/Controls'
import PlatformDialog from '../components/llms/PlatformDialog'
import { ACCESS, LetterTile, isCovered } from '../components/llms/platformModel'
import { relativeTime } from '../lib/time'

const GRID = 'minmax(0,1.6fr) 280px 120px 140px 72px'

function AccessSegment({ platform, disabled, onChange }) {
  return (
    <div className="ds-seg-group" role="radiogroup" aria-label={`Access for everyone on ${platform.name}`}>
      {ACCESS.map(a => {
        const on = platform.status === a.value
        return (
          <button key={a.value} type="button" role="radio" aria-checked={on} disabled={disabled}
            className={`ds-seg${on ? ' on' : ''}`} onClick={() => !on && onChange(a.value)}
            style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, whiteSpace: 'nowrap' }}>
            <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 999, background: a.dot }} />{a.label}
          </button>
        )
      })}
    </div>
  )
}

function RowMenu({ platform, onEdit, onDelete }) {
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
      <button type="button" className="ds-ibtn" aria-label={`More actions for ${platform.name}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <MoreHorizontal size={16} />
      </button>
      {open && (
        <div className="ds-menu" role="menu">
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onEdit() }}>Edit platform</button>
          <button type="button" role="menuitem" className="danger" onClick={() => { setOpen(false); onDelete() }}>Remove platform</button>
        </div>
      )}
    </div>
  )
}

export default function LLMs() {
  const [llms, setLlms] = useState([])
  const [activity, setActivity] = useState({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(new Set())
  const [dialog, setDialog] = useState(null) // {kind:'add'} | {kind:'edit', platform} | {kind:'remove', platform}
  const [toast, setToast] = useState(null)

  const notify = useCallback((message, type = 'success') => {
    setToast({ message, type })
    setTimeout(() => setToast(null), 3000)
  }, [])

  const load = useCallback(() => Promise.all([
    api.get('/llms').then(r => setLlms(r.data.llms)),
    api.get('/llms/activity').then(r => setActivity(Object.fromEntries(r.data.activity.map(a => [a.id, a])))).catch(() => {}),
  ]).then(() => setLoadError(null)).catch(() => setLoadError('Could not load platforms.')).finally(() => setLoading(false)), [])

  useEffect(() => { load() }, [load])

  async function changeAccess(platform, status) {
    const before = platform.status
    setBusy(prev => new Set(prev).add(platform.id))
    setLlms(prev => prev.map(l => (l.id === platform.id ? { ...l, status } : l)))
    try {
      const { data } = await api.patch(`/llms/${platform.id}`, { status })
      setLlms(prev => prev.map(l => (l.id === platform.id ? data.llm : l)))
      notify(`${platform.name} set to ${ACCESS.find(a => a.value === status).label.toLowerCase()}`)
    } catch (e) {
      setLlms(prev => prev.map(l => (l.id === platform.id ? { ...l, status: before } : l)))
      notify(e.response?.data?.error || 'Could not change access.', 'error')
    } finally {
      setBusy(prev => { const n = new Set(prev); n.delete(platform.id); return n })
    }
  }

  async function remove(platform) {
    await api.delete(`/llms/${platform.id}`)
    setLlms(prev => prev.filter(l => l.id !== platform.id))
    notify(`${platform.name} removed`)
  }

  const counts = useMemo(() => {
    const c = { allowed: 0, warn: 0, blocked: 0 }
    llms.forEach(l => { c[l.status] = (c[l.status] ?? 0) + 1 })
    return c
  }, [llms])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? llms.filter(l => l.name.toLowerCase().includes(q) || l.domain.toLowerCase().includes(q)) : llms
  }, [llms, query])

  const summary = loading ? 'Loading…'
    : `${llms.length} AI platform${llms.length === 1 ? '' : 's'} monitored. ${counts.allowed} allowed, ${counts.warn} on warn, ${counts.blocked} blocked.`

  return (
    <div className="ds-content">
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: '-0.01em' }}>LLM control</h1>
          <p className="ds-caption" style={{ margin: 0, fontSize: 13 }}>{summary}</p>
        </div>
        <Button variant="primary" onClick={() => setDialog({ kind: 'add' })}><Plus size={16} aria-hidden="true" />Add platform</Button>
      </div>

      <section aria-label="Access summary" className="ds-card" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', overflow: 'hidden' }}>
        {ACCESS.map((a, i) => (
          <div key={a.value} style={{ padding: '16px 22px', display: 'flex', flexDirection: 'column', gap: 8, borderRight: i < ACCESS.length - 1 ? '1px solid var(--ds-hairline)' : 0 }}>
            <div className="ds-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: a.dot }} />{a.value === 'blocked' ? 'Blocked' : a.label}
            </div>
            <div className="ds-num" style={{ fontSize: 28, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1 }}>{loading ? '—' : counts[a.value]}</div>
            <div className="ds-caption">{a.meaning}</div>
          </div>
        ))}
      </section>

      <section aria-label="Platforms" className="ds-card" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '16px 22px 12px', flexWrap: 'wrap' }}>
          <h2 className="ds-card-title">Platforms</h2>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center', width: 240, maxWidth: '100%' }}>
            <Search size={16} aria-hidden="true" style={{ position: 'absolute', left: 11, color: 'var(--ds-text-4)' }} />
            <input type="search" className="ds-search" aria-label="Filter platforms" placeholder="Filter by name or domain" value={query} onChange={e => setQuery(e.target.value)}
              style={{ background: 'var(--ds-surface)', height: 34, paddingLeft: 34, paddingRight: 12 }} />
          </div>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <div role="table" aria-label="Platforms" style={{ minWidth: 860 }}>
            <div role="row" className="ds-label" style={{ display: 'grid', gridTemplateColumns: GRID, gap: 12, alignItems: 'center', padding: '8px 22px', borderTop: '1px solid var(--ds-hairline)', borderBottom: '1px solid var(--ds-hairline)', background: 'var(--ds-subtle)', letterSpacing: '0.06em' }}>
              <span role="columnheader">Platform</span>
              <span role="columnheader">Access for everyone</span>
              <span role="columnheader">Violations, 14d</span>
              <span role="columnheader">Last violation</span>
              <span role="columnheader" className="ds-sr-only">Actions</span>
            </div>
            {loading ? (
              <div className="ds-caption" style={{ padding: 32, textAlign: 'center' }}>Loading platforms…</div>
            ) : loadError ? (
              <div role="alert" style={{ padding: 32, textAlign: 'center', color: 'var(--ds-block-fg)', fontSize: 13 }}>{loadError}</div>
            ) : visible.length === 0 ? (
              <div style={{ padding: '40px 24px', textAlign: 'center' }}>
                <p style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{query ? 'No platforms match this filter' : 'No platforms yet'}</p>
                <p className="ds-caption" style={{ margin: '6px 0 0' }}>{query ? 'Try a different name or domain.' : 'Add the AI tools your organisation uses.'}</p>
              </div>
            ) : visible.map(l => {
              const act = activity[l.id]
              const n = act?.violations_14d ?? 0
              const covered = isCovered(l.domain)
              let redirectHost = null
              if (l.status === 'blocked' && l.action_on_block === 'redirect' && l.redirect_to) {
                try { redirectHost = new URL(l.redirect_to).hostname } catch { redirectHost = null }
              }
              return (
                <div key={l.id} role="row" className="ds-row" style={{ display: 'grid', gridTemplateColumns: GRID, gap: 12, alignItems: 'center', padding: '12px 22px', minHeight: 64, boxSizing: 'border-box', borderBottom: '1px solid var(--ds-hairline)', fontSize: 13 }}>
                  <span role="cell" style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                    <LetterTile name={l.name} />
                    <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, lineHeight: 1.3 }}>
                      <span style={{ fontWeight: 500 }}>{l.name}</span>
                      <span className="ds-mono" style={{ fontSize: 11, color: 'var(--ds-text-3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{l.domain}</span>
                      {!covered && <span style={{ fontSize: 11, color: 'var(--ds-warn-fg)' }}>Not enforced: the extension does not run here yet</span>}
                    </span>
                  </span>
                  <span role="cell" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <AccessSegment platform={l} disabled={busy.has(l.id)} onChange={s => changeAccess(l, s)} />
                    {redirectHost && <span style={{ fontSize: 11, color: 'var(--ds-text-3)' }}>Redirects to <span className="ds-mono">{redirectHost}</span></span>}
                  </span>
                  <span role="cell" className="ds-num" style={{ color: n ? 'var(--ds-ink)' : 'var(--ds-text-4)' }}>{n}</span>
                  <span role="cell" style={{ color: 'var(--ds-text-3)' }} title={act?.last_violation_at ? new Date(act.last_violation_at).toLocaleString('en-GB') : undefined}>
                    {act?.last_violation_at ? relativeTime(act.last_violation_at) : 'None yet'}
                  </span>
                  <span role="cell" style={{ display: 'flex', justifyContent: 'flex-end', gap: 2 }}>
                    <button type="button" className="ds-ibtn" aria-label={`Edit ${l.name}`} onClick={() => setDialog({ kind: 'edit', platform: l })}><Pencil size={15} /></button>
                    <RowMenu platform={l} onEdit={() => setDialog({ kind: 'edit', platform: l })} onDelete={() => setDialog({ kind: 'remove', platform: l })} />
                  </span>
                </div>
              )
            })}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 22px', fontSize: 12, color: 'var(--ds-text-3)' }}>
          <Info size={14} aria-hidden="true" style={{ flex: 'none' }} />
          <span>Access changes apply to every connected browser within a minute. Rules run on every platform the extension covers, whatever its access.</span>
        </div>
      </section>

      {(dialog?.kind === 'add' || dialog?.kind === 'edit') && (
        <PlatformDialog key={dialog.platform?.id ?? 'new'} platform={dialog.platform} onClose={() => setDialog(null)}
          onSaved={(llm, msg) => { setLlms(prev => (prev.some(x => x.id === llm.id) ? prev.map(x => (x.id === llm.id ? llm : x)) : [...prev, llm])); notify(msg); load() }} />
      )}
      {dialog?.kind === 'remove' && (
        <RemoveDialog platform={dialog.platform} onClose={() => setDialog(null)} onConfirm={() => remove(dialog.platform)} />
      )}
      {toast && <Toast message={toast.message} type={toast.type} />}
    </div>
  )
}

function RemoveDialog({ platform, onClose, onConfirm }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  async function go() {
    setBusy(true); setError(null)
    try { await onConfirm(); onClose() } catch (e) { setError(e.response?.data?.error || 'Could not remove the platform.'); setBusy(false) }
  }
  return (
    <Dialog title={`Remove ${platform.name}`} width={440} onClose={onClose}
      footer={<><span /><div style={{ display: 'flex', gap: 8 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button className="danger" onClick={go} disabled={busy}>{busy ? 'Removing…' : 'Remove'}</Button>
      </div></>}>
      <p style={{ margin: 0, fontSize: 14, color: 'var(--ds-text-2)' }}>
        {platform.domain} leaves the list and its access setting is dropped. Rules keep running there if the extension covers the site. Past violations are kept.
      </p>
      {error && <p className="ds-error" role="alert" style={{ marginTop: 12 }}>{error}</p>}
    </Dialog>
  )
}
