// Violations per day (or per hour), three segments bottom to top: Warn, Redact,
// Block. series: [{ date: 'YYYY-MM-DD' | 'YYYY-MM-DDTHH', warn, redact, block }].
// Max rounds up to an even number (minimum 2); ticks at 0, mid and max.

function hourLabel(key, i) {
  const h = key.slice(11, 13)
  return i % 3 === 0 ? h : ''
}

function dayLabel(iso, i, n) {
  const d = new Date(iso + 'T12:00:00')
  const every = n <= 14 ? 1 : n <= 30 ? 5 : 15
  if (i === 0 || i === n - 1) return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  if (n <= 14) return String(d.getDate())
  return (n - 1 - i) % every === 0 ? String(d.getDate()) : ''
}

export default function StackedBarChart({ series, height: H = 180, granularity = 'day' }) {
  const n = series.length
  const hourly = granularity === 'hour'
  const label = (d, i) => (hourly ? hourLabel(d.date, i) : dayLabel(d.date, i, n))
  const tip = (d) => (hourly ? `${d.date.slice(11, 13)}:00` : dayLabel(d.date, 0, 1))
  const totals = series.map(d => d.warn + d.redact + d.block)
  const niceMax = Math.ceil(Math.max(2, ...totals) / 2) * 2
  const px = v => Math.round((v / niceMax) * H)
  const gap = n <= 14 ? 10 : n <= 30 ? 4 : 1
  const showTotals = n <= 30
  const sum = (k) => series.reduce((a, d) => a + d[k], 0)
  const summary = `${hourly ? 'Today, by hour' : `Last ${n} days`}: ${sum('warn')} warn, ${sum('redact')} redact, ${sum('block')} block.`

  return (
    <div style={{ display: 'flex', gap: 12 }}>
      <div aria-hidden="true" className="ds-num" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', height: H, fontSize: 11, color: 'var(--ds-text-4)', textAlign: 'right', minWidth: 18 }}>
        <span>{niceMax}</span><span>{niceMax / 2}</span><span>0</span>
      </div>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div role="img" aria-label={summary} style={{ position: 'relative', height: H }}>
          <div style={{ position: 'absolute', left: 0, right: 0, top: 0, borderTop: '1px dashed var(--ds-border)' }} />
          <div style={{ position: 'absolute', left: 0, right: 0, top: '50%', borderTop: '1px dashed var(--ds-border)' }} />
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, borderTop: '1px solid var(--ds-control)' }} />
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'flex-end', gap, padding: '0 4px' }}>
            {series.map((d, i) => (
              <div key={d.date} title={`${tip(d)}: ${d.warn} warn, ${d.redact} redact, ${d.block} block`}
                style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'stretch', height: '100%' }}>
                {showTotals && (
                  <span className="ds-num" style={{ fontSize: 11, color: 'var(--ds-text-2)', textAlign: 'center', marginBottom: 4, minHeight: 16 }}>
                    {totals[i] ? totals[i] : ''}
                  </span>
                )}
                <div style={{ background: 'var(--ds-block-bar)', height: px(d.block), borderRadius: '3px 3px 0 0' }} />
                <div style={{ background: 'var(--ds-redact-bar)', height: px(d.redact) }} />
                <div style={{ background: 'var(--ds-warn-bar)', height: px(d.warn), borderRadius: '0 0 2px 2px' }} />
              </div>
            ))}
          </div>
        </div>
        <div aria-hidden="true" style={{ display: 'flex', gap, padding: '0 4px' }}>
          {series.map((d, i) => (
            <span key={d.date} className="ds-num" style={{ flex: 1, minWidth: 0, textAlign: 'center', fontSize: 11, color: 'var(--ds-text-4)', whiteSpace: 'nowrap', overflow: 'visible' }}>
              {label(d, i)}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
