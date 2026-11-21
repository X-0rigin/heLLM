import { useEffect, useMemo, useState, useCallback } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import api from '../lib/api'
import { browserTimezone, relativeTime, minutesAgo } from '../lib/time'
import { LLM_COLORS, llmName, shortPage } from '../lib/llm'
import { exportViolationsCsv } from '../lib/exportCsv'
import Button from '../components/ui/Button'
import SegmentControl from '../components/ui/SegmentControl'
import KpiCell from '../components/overview/KpiCell'
import ActionChip from '../components/overview/ActionChip'
import TermChip from '../components/overview/TermChip'
import BarListRow from '../components/overview/BarList'
import StackedBarChart from '../components/overview/StackedBarChart'
import PostureCard from '../components/overview/PostureCard'

const RANGES = [
  { value: 14, label: '14d' },
  { value: 30, label: '30d' },
  { value: 90, label: '90d' },
]
const REFRESH_MS = 60_000
const RULE_LABEL = { keyword: 'Keyword', pii: 'Pattern', regex: 'Pattern', file: 'File', code: 'Code' }
const MAIN_LLMS = ['Claude', 'ChatGPT', 'Gemini']

// Internal keys shown in words.
const termLabel = (keyword) => (keyword === 'file_upload' ? 'File upload' : keyword)

function delta(current, previous) {
  const d = current - previous
  return d > 0 ? `+${d}` : d < 0 ? `−${Math.abs(d)}` : '0'
}

function initials(name, email) {
  const src = (name || email || '?').trim()
  const parts = src.split(/[\s@.]+/).filter(Boolean)
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : src.slice(0, 2)).toUpperCase()
}

// Score kept from the previous Overview: rules deployed, share hard-blocked,
// weekly trend, and a penalty for a burst of blocks today.
function posture(data) {
  const { kpis, active_rules: rules, range_totals: rt } = data
  const coverage = rt.total > 0 ? rt.hard_block / rt.total : 0
  const rising = kpis.week > kpis.prev_week_same_span
  let score = 50
  if (rules >= 8) score += 20
  if (rules === 0) score -= 10
  if (coverage >= 0.5) score += 15
  if (!rising) score += 15
  if (kpis.blocks_today > 5) score -= 20
  score = Math.min(100, Math.max(0, score))

  const trend = rising ? 'Rising' : kpis.week < kpis.prev_week_same_span ? 'Falling' : 'Stable'
  return {
    score,
    factors: [
      { name: 'Block coverage', caption: 'Share of violations hard-blocked', value: `${Math.round(coverage * 100)}%`,
        status: coverage >= 0.5 ? 'ok' : coverage >= 0.2 ? 'watch' : 'attention' },
      { name: 'Active rules', caption: 'Protection rules deployed', value: String(rules),
        status: rules >= 8 ? 'ok' : rules > 0 ? 'watch' : 'attention' },
      { name: 'Weekly trend', caption: 'Violations compared with last week', value: trend,
        status: rising ? 'watch' : 'ok' },
    ],
  }
}

function Card({ label, title, action, children, padding = '18px 22px', gap = 14 }) {
  return (
    <section aria-label={label ?? title} className="ds-card" style={{ padding, display: 'flex', flexDirection: 'column', gap }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <h2 className="ds-card-title">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function Empty({ children }) {
  return <p className="ds-caption" style={{ margin: 0, padding: '6px 0' }}>{children}</p>
}

const GRID = '96px 1.3fr 1.1fr 84px 90px 90px 1.3fr'

function RecentTable({ rows, monthTotal }) {
  return (
    <section aria-label="Recent violations" className="ds-card" style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '18px 22px 14px' }}>
        <h2 className="ds-card-title">Recent violations</h2>
        <Link to="/violations" className="ds-link" style={{ fontSize: 13 }}>View all</Link>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <div role="table" aria-label="Recent violations" style={{ minWidth: 760 }}>
          <div role="row" style={{ display: 'grid', gridTemplateColumns: GRID, gap: 12, padding: '8px 22px', borderTop: '1px solid var(--ds-hairline)', borderBottom: '1px solid var(--ds-hairline)', background: 'var(--ds-subtle)', fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--ds-text-3)' }}>
            {['Time', 'User', 'Matched', 'Rule', 'Action', 'LLM', 'Page'].map(h => <span role="columnheader" key={h}>{h}</span>)}
          </div>
          {rows.length === 0 && (
            <div style={{ padding: '18px 22px' }}><Empty>No violations recorded yet.</Empty></div>
          )}
          {rows.map(r => {
            const llm = llmName(r.url)
            const who = r.user_name || r.user_email || 'Unknown user'
            return (
              <div role="row" key={r.id} className="ds-row" style={{ display: 'grid', gridTemplateColumns: GRID, gap: 12, alignItems: 'center', padding: '11px 22px', borderBottom: '1px solid var(--ds-hairline)', fontSize: 13 }}>
                <span role="cell" className="ds-num" style={{ color: 'var(--ds-text-3)' }} title={new Date(r.created_at).toLocaleString()}>{relativeTime(r.created_at)}</span>
                <span role="cell" style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <span aria-hidden="true" style={{ width: 24, height: 24, borderRadius: 999, background: 'var(--ds-muted)', color: 'var(--ds-text-2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 600, flex: 'none' }}>{initials(r.user_name, r.user_email)}</span>
                  <span title={r.user_email || undefined} style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 500 }}>{who}</span>
                </span>
                <span role="cell" style={{ minWidth: 0, display: 'flex' }}><TermChip>{r.rule_label && r.rule_type === 'pii' ? r.rule_label : termLabel(r.keyword)}</TermChip></span>
                <span role="cell" style={{ color: 'var(--ds-text-2)' }}>{r.keyword === 'file_upload' ? 'File' : RULE_LABEL[r.rule_type] ?? 'Keyword'}</span>
                <span role="cell"><ActionChip action={r.action} /></span>
                <span role="cell" style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--ds-text-2)' }}>
                  <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: LLM_COLORS[llm] }} />{llm}
                </span>
                <span role="cell" className="ds-mono" title={r.url || undefined} style={{ fontSize: 11, color: 'var(--ds-text-3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{shortPage(r.url)}</span>
              </div>
            )
          })}
        </div>
      </div>
      <div className="ds-caption" style={{ padding: '12px 22px' }}>
        {rows.length === 0 ? '' : rows.length >= monthTotal
          ? `Showing all ${monthTotal} violation${monthTotal === 1 ? '' : 's'} recorded this month.`
          : `Showing the ${rows.length} most recent of ${monthTotal} this month.`}
      </div>
    </section>
  )
}

export default function Overview() {
  const navigate = useNavigate()
  const [days, setDays] = useState(14)
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [now, setNow] = useState(Date.now())
  const [exporting, setExporting] = useState(false)

  const load = useCallback(() => {
    api.get('/dashboard', { params: { days, tz: browserTimezone() } })
      .then(r => { setData(r.data); setError(null) })
      .catch(() => setError('Could not load the overview. Retrying in a minute.'))
  }, [days])

  useEffect(() => {
    load()
    const t = setInterval(load, REFRESH_MS)
    return () => clearInterval(t)
  }, [load])

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])

  const view = useMemo(() => {
    if (!data) return null
    const llmRows = [...MAIN_LLMS.map(name => ({ name, count: 0 })), ...data.by_llm_week.filter(x => !MAIN_LLMS.includes(x.llm)).map(x => ({ name: x.llm, count: 0 }))]
    for (const x of data.by_llm_week) {
      const row = llmRows.find(r => r.name === x.llm)
      if (row) row.count = x.count
    }
    const llmTotal = Math.max(1, llmRows.reduce((a, x) => a + x.count, 0))
    const llmMax = Math.max(1, ...llmRows.map(x => x.count))
    const termMax = Math.max(1, ...data.top_terms.map(x => x.count))
    const chartEmpty = data.series.every(d => d.warn + d.redact + d.block === 0)
    return {
      llm: llmRows.map(x => ({ ...x, share: `${Math.round((x.count / llmTotal) * 100)}%`, width: `${Math.round((x.count / llmMax) * 100)}%` })),
      terms: data.top_terms.map(x => ({ ...x, width: `${Math.round((x.count / termMax) * 100)}%` })),
      chartEmpty,
      posture: posture(data),
    }
  }, [data])

  async function exportReport() {
    setExporting(true)
    try {
      const to = new Date()
      const from = new Date(); from.setDate(from.getDate() - (days - 1))
      const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      const rows = []
      for (let offset = 0; ; offset += 200) {
        const { data: page } = await api.get('/violations', { params: { from: iso(from), to: iso(to), limit: 200, offset } })
        rows.push(...page.violations)
        if (rows.length >= page.total || page.violations.length === 0) break
      }
      exportViolationsCsv(rows, `hellm-violations-last-${days}-days-${iso(to)}.csv`)
    } finally {
      setExporting(false)
    }
  }

  const k = data?.kpis
  return (
    <div className="ds-content">
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: '-0.01em' }}>Overview</h1>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--ds-text-3)' }}>
            Data protection across Claude, ChatGPT and Gemini.{data ? ` Updated ${minutesAgo(data.generated_at, now)}.` : ''}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <label className="ds-btn" style={{ position: 'relative', paddingRight: 34 }}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
            <span className="ds-sr-only">Date range</span>
            <select value={days} onChange={e => setDays(Number(e.target.value))}
              style={{ appearance: 'none', border: 0, background: 'transparent', font: 'inherit', color: 'inherit', cursor: 'pointer', outline: 'none' }}>
              {RANGES.map(r => <option key={r.value} value={r.value}>Last {r.value} days</option>)}
            </select>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ position: 'absolute', right: 12, pointerEvents: 'none' }}><path d="M6 9l6 6 6-6" /></svg>
          </label>
          <Button onClick={exportReport} disabled={exporting || !data}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11M7 10l5 5 5-5M4 19h16" /></svg>
            <span>{exporting ? 'Exporting…' : 'Export report'}</span>
          </Button>
          <Button variant="primary" onClick={() => navigate('/rules?new=1')}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg>
            <span>New rule</span>
          </Button>
        </div>
      </div>

      {error && <p role="alert" className="ds-caption" style={{ margin: 0 }}>{error}</p>}

      {!data ? (
        <div className="ds-card" style={{ padding: 22 }}><p className="ds-caption" style={{ margin: 0 }}>Loading overview…</p></div>
      ) : (
        <>
          <section aria-label="Key figures" className="ds-card ds-kpis">
            <KpiCell label="Violations today" value={k.today} note={{ text: delta(k.today, k.yesterday_same_time) }} caption="vs yesterday" />
            <KpiCell label="This week" value={k.week} note={{ text: delta(k.week, k.prev_week_same_span) }} caption="vs last week" />
            <KpiCell label="This month" value={k.month} note={{ text: delta(k.month, k.prev_month_same_span) }} caption="vs last month" />
            <KpiCell label="Hard blocks today" value={k.blocks_today}
              note={{ tone: 'positive', text: k.blocks_today === 0 ? 'No hard blocks today' : 'Stopped before sending' }} />
          </section>

          <div className="ds-two-col">
            <section aria-label="Violations over time" className="ds-card" style={{ padding: '20px 22px 18px', display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <h2 className="ds-card-title">Violations over time</h2>
                  <span className="ds-caption">
                    {view.chartEmpty ? 'No violations recorded in this period' : `Daily count by enforcement action, last ${days} days`}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 12, color: 'var(--ds-text-2)' }}>
                    {[['Warn', 'var(--ds-warn-bar)'], ['Redact', 'var(--ds-redact-bar)'], ['Block', 'var(--ds-block-bar)']].map(([l, c]) => (
                      <span key={l} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 3, background: c }} />{l}
                      </span>
                    ))}
                  </div>
                  <SegmentControl label="Chart range" options={RANGES} value={days} onChange={setDays} />
                </div>
              </div>
              <StackedBarChart series={data.series} />
            </section>

            <PostureCard score={view.posture.score} factors={view.posture.factors} />
          </div>

          <div className="ds-two-col" style={{ alignItems: 'start' }}>
            <RecentTable rows={data.recent} monthTotal={k.month} />

            <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>
              <Card label="Violations by LLM" title="By LLM" action={<span className="ds-caption">This week</span>}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {view.llm.map(l => (
                    <BarListRow key={l.name} label={l.name} color={LLM_COLORS[l.name] ?? LLM_COLORS.Other} count={l.count} share={l.share} width={l.width} />
                  ))}
                </div>
              </Card>

              <Card title="Top matched terms" gap={12} action={<Link to="/rules" className="ds-link" style={{ fontSize: 12 }}>All rules</Link>}>
                {view.terms.length === 0 ? <Empty>No matches in the last {days} days.</Empty> : (
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {view.terms.map(t => (
                      <div key={t.keyword} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--ds-hairline)' }}>
                        <TermChip maxWidth="55%">{termLabel(t.keyword)}</TermChip>
                        <div aria-hidden="true" style={{ flex: 1, height: 6, borderRadius: 999, background: 'var(--ds-muted)', overflow: 'hidden' }}>
                          <div style={{ height: '100%', borderRadius: 999, background: 'var(--ds-accent)', width: t.width }} />
                        </div>
                        <span className="ds-num" style={{ fontSize: 13, fontWeight: 600, minWidth: 24, textAlign: 'right' }}>{t.count}</span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card label="Users with most violations" title="Users to review" gap={12} action={<Link to="/users" className="ds-link" style={{ fontSize: 12 }}>All users</Link>}>
                {data.top_users.length === 0 ? <Empty>Nobody has triggered a rule in the last {days} days.</Empty> : (
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {data.top_users.map(u => {
                      const row = (
                        <>
                          <span aria-hidden="true" style={{ width: 30, height: 30, borderRadius: 999, background: 'var(--ds-accent-soft)', color: 'var(--ds-accent)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 600, flex: 'none' }}>{initials(u.name, u.email)}</span>
                          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1, lineHeight: 1.3 }}>
                            <span style={{ fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--ds-ink)' }}>{u.name || u.email}</span>
                            {u.name && <span style={{ fontSize: 11, color: 'var(--ds-text-3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.email}</span>}
                          </div>
                          <span className="ds-num" style={{ fontSize: 12, fontWeight: 600, background: 'var(--ds-muted)', color: 'var(--ds-ink)', borderRadius: 999, padding: '2px 9px' }}>{u.count}</span>
                        </>
                      )
                      const style = { display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderBottom: '1px solid var(--ds-hairline)', textDecoration: 'none' }
                      return u.user_id
                        ? <Link key={u.email} to={`/users/${u.user_id}`} className="ds-row" style={style}>{row}</Link>
                        : <div key={u.email} style={style}>{row}</div>
                    })}
                  </div>
                )}
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
