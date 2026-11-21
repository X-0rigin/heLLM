import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Download, Search, MoreHorizontal, X } from 'lucide-react'
import api from '../lib/api'
import Button from '../components/ui/Button'
import Dialog from '../components/ui/Dialog'
import SegmentControl from '../components/ui/SegmentControl'
import ActionChip from '../components/overview/ActionChip'
import BarListRow from '../components/overview/BarList'
import StackedBarChart from '../components/overview/StackedBarChart'
import ViolationDrawer, { Highlighted } from '../components/violations/ViolationDrawer'
import FilterMenu from '../components/ui/FilterMenu'
import { Toast } from '../components/Controls'
import { TYPE_LABEL } from '../components/rules/ruleModel'
import { LLM_COLORS, llmName } from '../lib/llm'
import { browserTimezone, relativeTime } from '../lib/time'
import { exportViolationsCsv } from '../lib/exportCsv'
import { STATUS, violationRef, initials, displayUser, typedText, listNames } from '../lib/violationView'

const RANGES = [['today', 'Today'], ['7d', '7 days'], ['14d', '14 days'], ['30d', '30 days']]
const RANGE_DAYS = { today: 1, '7d': 7, '14d': 14, '30d': 30 }
const RANGE_LABEL = { today: 'Today', '7d': 'Last 7 days', '14d': 'Last 14 days', '30d': 'Last 30 days' }
const STATUS_OPTIONS = [['', 'All'], ['open', 'open'], ['resolved', 'resolved'], ['dismissed', 'dismissed']]
const ACTION_OPTIONS = [['', 'All'], ['hard_block', 'Block'], ['warn', 'Warn'], ['redact', 'Redact'], ['silent_log', 'Log']]
const LLM_OPTIONS = [['', 'All'], ...Object.keys(LLM_COLORS).filter(n => n !== 'Other').map(n => [n.toLowerCase(), n])]
const PAGE_SIZES = [20, 50, 100]
const GRID = '36px 150px 170px 100px 90px 100px minmax(0,2fr) 100px 90px 40px'
const REFRESH_MS = 15000
const EXPORT_CAP = 10000

function SummaryCell({ dot, label, value, meaning, last }) {
  return (
    <div style={{ padding: '16px 22px', display: 'flex', flexDirection: 'column', gap: 8, borderRight: last ? 0 : '1px solid var(--ds-hairline)' }} className="ds-kpi">
      <div className="ds-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: dot }} />{label}
      </div>
      <div className="ds-num" style={{ fontSize: 28, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1 }}>{value ?? '—'}</div>
      <div className="ds-caption">{meaning}</div>
    </div>
  )
}

function RowMenu({ v, onView, onStatus, onDelete }) {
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
  const item = (label, fn, cls) => (
    <button type="button" role="menuitem" className={cls} onClick={() => { setOpen(false); fn() }}>{label}</button>
  )
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" className="ds-ibtn" aria-label={`More actions for violation ${violationRef(v.id)}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <MoreHorizontal size={16} />
      </button>
      {open && (
        <div className="ds-menu" role="menu">
          {item('View details', onView)}
          {v.status === 'resolved' ? item('Reopen', () => onStatus('open')) : item('Mark resolved', () => onStatus('resolved'))}
          {v.status !== 'dismissed' && item('Dismiss', () => onStatus('dismissed'))}
          {item('Export', () => exportViolationsCsv([v], `hellm-${violationRef(v.id)}.csv`))}
          {item('Delete', onDelete, 'danger')}
        </div>
      )}
    </div>
  )
}

export default function Violations() {
  const [params, setParams] = useSearchParams()
  const tz = useMemo(() => browserTimezone(), [])
  const [range, setRange] = useState('14d')
  const [summary, setSummary] = useState(null)
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [status, setStatus] = useState('open')
  const [action, setAction] = useState('')
  const [llm, setLlm] = useState('')
  const [user, setUser] = useState('')
  const [users, setUsers] = useState([])
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(20)
  const [selected, setSelected] = useState(new Set())
  const [open, setOpen] = useState(null) // the violation shown in the drawer
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [exporting, setExporting] = useState(false)
  const [toast, setToast] = useState(null)
  const masterRef = useRef(null)

  const notify = useCallback((message, type = 'success') => {
    setToast({ message, type })
    setTimeout(() => setToast(null), 3000)
  }, [])

  useEffect(() => { const t = setTimeout(() => setDebounced(search.trim()), 300); return () => clearTimeout(t) }, [search])
  useEffect(() => { setPage(0); setSelected(new Set()) }, [range, debounced, status, action, llm, user, pageSize])

  useEffect(() => {
    api.get('/users').then(r => setUsers(r.data.users ?? [])).catch(() => {})
  }, [])

  const filters = useMemo(() => {
    const p = { range, tz }
    if (debounced) p.search = debounced
    if (status) p.status = status
    if (action) p.action = action
    if (llm) p.llm = llm
    if (user) p.user = user
    return p
  }, [range, tz, debounced, status, action, llm, user])

  const loadSummary = useCallback(() => {
    return api.get('/violations/summary', { params: { range, tz } }).then(r => setSummary(r.data)).catch(() => {})
  }, [range, tz])

  const loadRows = useCallback((silent = false) => {
    if (!silent) setLoading(true)
    return api.get('/violations', { params: { ...filters, limit: pageSize, offset: page * pageSize } })
      .then(r => { setRows(r.data.violations); setTotal(r.data.total ?? 0); setLoadError(null) })
      .catch(() => { if (!silent) setLoadError('Could not load violations.') })
      .finally(() => { if (!silent) setLoading(false) })
  }, [filters, page, pageSize])

  useEffect(() => { loadSummary() }, [loadSummary])
  useEffect(() => { loadRows() }, [loadRows])

  // New violations arrive while the page is open: refresh every 15 seconds
  // while the tab is visible, and on return to it.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible') return
      loadRows(true)
      loadSummary()
    }
    const timer = setInterval(refresh, REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [loadRows, loadSummary])

  // /violations?id=N (from notifications and search) opens that violation.
  useEffect(() => {
    const id = params.get('id')
    if (!id) return
    api.get(`/violations/${encodeURIComponent(id)}`)
      .then(r => setOpen(r.data))
      .catch(() => notify('That violation no longer exists.', 'error'))
  }, [params, notify])

  function closeDrawer() {
    setOpen(null)
    if (params.get('id')) { params.delete('id'); setParams(params, { replace: true }) }
  }

  function applyUpdate(updated) {
    setRows(prev => prev.map(r => (r.id === updated.id ? { ...r, ...updated } : r)))
    setOpen(o => (o && o.id === updated.id ? { ...o, ...updated } : o))
    loadSummary()
  }

  async function setStatusFor(ids, next) {
    try {
      if (ids.length === 1) {
        const { data } = await api.patch(`/violations/${ids[0]}`, { status: next })
        applyUpdate(data)
      } else {
        await api.patch('/violations/bulk-status', { ids, status: next })
        setRows(prev => prev.map(r => (ids.includes(r.id) ? { ...r, status: next } : r)))
        loadSummary()
      }
      const verb = next === 'resolved' ? 'resolved' : next === 'dismissed' ? 'dismissed' : 'reopened'
      notify(ids.length === 1 ? `Violation ${verb}` : `${ids.length} violations ${verb}`)
    } catch (e) {
      notify(e.response?.data?.error || 'Could not update the status.', 'error')
    }
  }

  async function remove(ids) {
    await api.delete('/violations', { data: { ids } })
    setSelected(prev => { const n = new Set(prev); ids.forEach(id => n.delete(id)); return n })
    if (open && ids.includes(open.id)) closeDrawer()
    notify(ids.length === 1 ? 'Violation deleted' : `${ids.length} violations deleted`)
    await Promise.all([loadRows(true), loadSummary()])
  }

  async function exportAll() {
    setExporting(true)
    try {
      const all = []
      for (let offset = 0; offset < EXPORT_CAP; offset += 200) {
        const { data } = await api.get('/violations', { params: { ...filters, limit: 200, offset } })
        all.push(...data.violations)
        if (all.length >= data.total || data.violations.length === 0) break
      }
      exportViolationsCsv(all)
    } catch {
      notify('Could not export violations.', 'error')
    } finally {
      setExporting(false)
    }
  }

  // Selection
  const pageIds = rows.map(r => r.id)
  const allChecked = pageIds.length > 0 && pageIds.every(id => selected.has(id))
  const someChecked = !allChecked && pageIds.some(id => selected.has(id))
  useEffect(() => { if (masterRef.current) masterRef.current.indeterminate = someChecked }, [someChecked])
  const toggleRow = (id) => setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  const selectedIds = [...selected]

  // Drawer stepping follows the rows on screen.
  const openIndex = open ? rows.findIndex(r => r.id === open.id) : -1
  const onPrev = openIndex > 0 ? () => setOpen(rows[openIndex - 1]) : null
  const onNext = openIndex >= 0 && openIndex < rows.length - 1 ? () => setOpen(rows[openIndex + 1]) : null

  // Header copy
  const c = summary?.counts
  const days = RANGE_DAYS[range]
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
  const headline = !c ? 'Loading…'
    : range === 'today'
      ? `${plural(c.total, 'violation')} today. ${c.open} open for review.`
      : `${plural(c.total, 'violation')} in the last ${days} days${c.total > 0 && c.today === c.total ? ', all today' : c.today > 0 ? `, ${c.today} today` : ''}. ${c.open} open for review.`

  const byLlm = summary?.by_llm ?? []
  const llmTotal = byLlm.reduce((a, r) => a + r.count, 0)
  const llmMax = Math.max(1, ...byLlm.map(r => r.count))
  const quiet = (summary?.monitored_llms ?? []).filter(n => !byLlm.some(r => r.llm === n))
  const chartEmpty = summary && summary.series.every(d => d.warn + d.redact + d.block === 0)

  const userOptions = [['', 'All'], ...users.map(u => [u.email, u.name || u.email])]
  const first = total === 0 ? 0 : page * pageSize + 1
  const last = Math.min(total, (page + 1) * pageSize)
  const anyFilter = debounced || status || action || llm || user

  return (
    <div className="ds-content">
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: '-0.01em' }}>Violations</h1>
          <p className="ds-caption" style={{ margin: 0, fontSize: 13 }}>{headline}</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <SegmentControl label="Period" options={RANGES.map(([value, label]) => ({ value, label }))} value={range} onChange={setRange} />
          <Button onClick={exportAll} disabled={exporting}><Download size={16} aria-hidden="true" />{exporting ? 'Exporting…' : 'Export CSV'}</Button>
        </div>
      </div>

      <section aria-label="Summary" className="ds-card ds-kpis" style={{ overflow: 'hidden' }}>
        <SummaryCell dot="var(--ds-warn-bar)" label="Open for review" value={c?.open} meaning="Awaiting an admin decision" />
        <SummaryCell dot="var(--ds-block-bar)" label="Blocked" value={c?.hard_block} meaning="Messages stopped before sending" />
        <SummaryCell dot="var(--ds-warn-bar)" label="Warned" value={c?.warn} meaning="User was warned before sending" />
        <SummaryCell dot="var(--ds-redact-bar)" label="Redacted" value={c?.redact} meaning="Sensitive text masked in transit" last />
      </section>

      <div className="ds-two-col">
        <section aria-label="Violations over time" className="ds-card" style={{ padding: '18px 22px 16px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <h2 className="ds-card-title">Violations over time</h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 12, color: 'var(--ds-text-2)' }}>
              {[['Warn', 'var(--ds-warn-bar)'], ['Redact', 'var(--ds-redact-bar)'], ['Block', 'var(--ds-block-bar)']].map(([l, col]) => (
                <span key={l} style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 3, background: col }} />{l}</span>
              ))}
            </div>
          </div>
          {summary ? <StackedBarChart series={summary.series} height={140} granularity={summary.granularity} /> : <div style={{ height: 164 }} />}
          {chartEmpty && <p className="ds-caption" style={{ margin: 0, textAlign: 'center' }}>No violations recorded in this period</p>}
        </section>

        <section aria-label="Violations by LLM" className="ds-card" style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 className="ds-card-title">By LLM</h2>
            <span className="ds-caption">{RANGE_LABEL[range]}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {byLlm.length === 0
              ? <p className="ds-caption" style={{ margin: 0 }}>No violations in this period.</p>
              : byLlm.map(r => (
                <BarListRow key={r.llm} label={r.llm} color={LLM_COLORS[r.llm] ?? LLM_COLORS.Other} count={r.count}
                  share={`${Math.round((r.count / llmTotal) * 100)}%`} width={`${Math.round((r.count / llmMax) * 100)}%`} />
              ))}
          </div>
          {quiet.length > 0 && byLlm.length > 0 && (
            <div className="ds-caption" style={{ borderTop: '1px solid var(--ds-hairline)', paddingTop: 12, marginTop: 'auto' }}>
              {listNames(quiet)} {quiet.length === 1 ? 'is' : 'are'} monitored. No violations recorded there in this period.
            </div>
          )}
        </section>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center', width: 280, maxWidth: '100%' }}>
            <Search size={16} aria-hidden="true" style={{ position: 'absolute', left: 11, color: 'var(--ds-text-4)' }} />
            <input type="search" className="ds-search" aria-label="Search snippets, keywords and users" placeholder="Search snippets, keywords, users"
              value={search} onChange={e => setSearch(e.target.value)} style={{ background: 'var(--ds-surface)', paddingLeft: 34, paddingRight: 12 }} />
          </div>
          <FilterMenu label="Status" value={status} options={STATUS_OPTIONS} onChange={setStatus} />
          <FilterMenu label="Action" value={action} options={ACTION_OPTIONS} onChange={setAction} />
          <FilterMenu label="LLM" value={llm} options={LLM_OPTIONS} onChange={setLlm} />
          <FilterMenu label="User" value={user} options={userOptions} onChange={setUser} />
        </div>
        <span className="ds-caption ds-num" aria-live="polite">{loading ? 'Loading…' : `${total} result${total === 1 ? '' : 's'}`}</span>
      </div>

      <section aria-label="Violations list" className="ds-card" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {selected.size > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 22px', background: 'var(--ds-accent-soft)', borderBottom: '1px solid #D5E8DB', fontSize: 13, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600, color: 'var(--ds-accent)' }}>{plural(selected.size, 'violation')} selected</span>
            <span style={{ flex: 1 }} />
            <Button className="sm" onClick={() => setStatusFor(selectedIds, 'resolved')}>Mark resolved</Button>
            <Button className="sm" onClick={() => setStatusFor(selectedIds, 'dismissed')}>Dismiss</Button>
            <Button className="sm" onClick={() => exportViolationsCsv(rows.filter(r => selected.has(r.id)))}>Export selected</Button>
            <button type="button" className="ds-ibtn" aria-label="Clear selection" onClick={() => setSelected(new Set())}><X size={16} /></button>
          </div>
        )}
        <div style={{ overflowX: 'auto' }}>
          <div role="table" aria-label="Violations" style={{ minWidth: 1080 }}>
            <div role="row" className="ds-label" style={{ display: 'grid', gridTemplateColumns: GRID, gap: 12, alignItems: 'center', padding: '10px 22px', borderBottom: '1px solid var(--ds-hairline)', background: 'var(--ds-subtle)', letterSpacing: '0.06em' }}>
              <span role="columnheader" style={{ display: 'flex' }}>
                <input ref={masterRef} type="checkbox" className="ds-check" aria-label="Select all violations on this page" checked={allChecked}
                  onChange={() => setSelected(allChecked ? new Set() : new Set(pageIds))} />
              </span>
              {['Matched', 'User', 'Rule type', 'Action', 'LLM', 'Snippet', 'Status', 'Time'].map(h => <span key={h} role="columnheader">{h}</span>)}
              <span role="columnheader" className="ds-sr-only">Actions</span>
            </div>

            {loading && rows.length === 0 ? (
              <div className="ds-caption" style={{ padding: 32, textAlign: 'center' }}>Loading violations…</div>
            ) : loadError ? (
              <div role="alert" style={{ padding: 32, textAlign: 'center', color: 'var(--ds-block-fg)', fontSize: 13 }}>{loadError}</div>
            ) : rows.length === 0 ? (
              <div style={{ padding: '40px 24px', textAlign: 'center' }}>
                <p style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{anyFilter ? 'No violations match these filters' : 'No violations in this period'}</p>
                <p className="ds-caption" style={{ margin: '6px 0 0' }}>{anyFilter ? 'Try another status, action, LLM or user.' : 'Matches from connected browsers appear here within seconds.'}</p>
              </div>
            ) : rows.map(v => {
              const isSel = selected.has(v.id)
              const name = displayUser(v)
              const llmLabel = llmName(v.url)
              const st = STATUS[v.status] ?? STATUS.open
              const term = v.keyword === 'file_upload' ? 'file upload' : v.keyword
              return (
                <div key={v.id} role="row" className="ds-row" style={{ display: 'grid', gridTemplateColumns: GRID, gap: 12, alignItems: 'center', padding: '10px 22px', minHeight: 52, boxSizing: 'border-box', borderBottom: '1px solid var(--ds-hairline)', fontSize: 13, background: isSel ? '#F7FBF8' : undefined }}>
                  <span role="cell" style={{ display: 'flex' }}>
                    <input type="checkbox" className="ds-check" aria-label={`Select violation ${violationRef(v.id)}`} checked={isSel} onChange={() => toggleRow(v.id)} />
                  </span>
                  <span role="cell" style={{ minWidth: 0, display: 'flex' }}>
                    <button type="button" className="ds-term" title={term} onClick={() => setOpen(v)} aria-label={`Open violation ${violationRef(v.id)}: ${term}`}>{term}</button>
                  </span>
                  <span role="cell" style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }} title={v.user_email}>
                    <span aria-hidden="true" style={{ width: 24, height: 24, borderRadius: 999, background: 'var(--ds-muted)', color: 'var(--ds-text-2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 600, flex: 'none' }}>{initials(name)}</span>
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 500 }}>{name}</span>
                  </span>
                  <span role="cell" style={{ color: 'var(--ds-text-2)' }}>{TYPE_LABEL[v.rule_type] || 'Keyword'}</span>
                  <span role="cell"><ActionChip action={v.action} /></span>
                  <span role="cell" style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--ds-text-2)' }}>
                    <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: LLM_COLORS[llmLabel] }} />{llmLabel}
                  </span>
                  <span role="cell" className="ds-mono" style={{ fontSize: 12, color: 'var(--ds-text-2)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
                    <Highlighted v={v} text={typedText(v)} />
                  </span>
                  <span role="cell" style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--ds-text-2)' }}>
                    <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: st.dot }} />{st.label}
                  </span>
                  <span role="cell" className="ds-num" title={new Date(v.created_at).toLocaleString('en-GB')} style={{ color: 'var(--ds-text-3)', whiteSpace: 'nowrap' }}>{relativeTime(v.created_at)}</span>
                  <span role="cell" style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <RowMenu v={v} onView={() => setOpen(v)} onStatus={next => setStatusFor([v.id], next)} onDelete={() => setConfirmDelete(v)} />
                  </span>
                </div>
              )
            })}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 22px', fontSize: 12, color: 'var(--ds-text-3)', flexWrap: 'wrap' }}>
          <span className="ds-num">{total === 0 ? 'No results' : `Showing ${first} to ${last} of ${total}`}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <label htmlFor="v-page-size">Rows per page</label>
            <select id="v-page-size" className="ds-select" value={pageSize} onChange={e => setPageSize(Number(e.target.value))} style={{ height: 30, fontSize: 12 }}>
              {PAGE_SIZES.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
            <Button className="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
            <Button className="sm" disabled={last >= total} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        </div>
      </section>

      {open && <ViolationDrawer key="drawer" violation={open} onClose={closeDrawer} onPrev={onPrev} onNext={onNext} onChanged={applyUpdate} />}
      {confirmDelete && (
        <Dialog title="Delete violation" width={440} onClose={() => setConfirmDelete(null)}
          footer={<><span />
            <div style={{ display: 'flex', gap: 8 }}>
              <Button onClick={() => setConfirmDelete(null)}>Cancel</Button>
              <Button className="danger" onClick={() => { const id = confirmDelete.id; setConfirmDelete(null); remove([id]).catch(() => notify('Could not delete the violation.', 'error')) }}>Delete</Button>
            </div></>}>
          <p style={{ margin: 0, fontSize: 14, color: 'var(--ds-text-2)' }}>
            {violationRef(confirmDelete.id)} and its captured text are removed permanently. Use Dismiss instead to keep the record.
          </p>
        </Dialog>
      )}
      {toast && <Toast message={toast.message} type={toast.type} />}
    </div>
  )
}
