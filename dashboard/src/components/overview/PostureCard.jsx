import { Link } from 'react-router-dom'
import StatusDot from '../ui/StatusDot'

// Band: 0-49 at risk (block red), 50-79 moderate (warn amber), 80+ strong (ok green).
export function postureBand(score) {
  if (score < 50) return { label: 'At risk',  bar: 'var(--ds-block-bar)', bg: 'var(--ds-block-bg)',  fg: 'var(--ds-block-fg)' }
  if (score < 80) return { label: 'Moderate', bar: 'var(--ds-warn-bar)',  bg: 'var(--ds-warn-bg)',   fg: 'var(--ds-warn-fg)' }
  return             { label: 'Strong',   bar: 'var(--ds-ok)',        bg: 'var(--ds-accent-soft)', fg: 'var(--ds-accent)' }
}

// factors: [{ name, caption, value, status }]
export default function PostureCard({ score, factors }) {
  const band = postureBand(score)
  return (
    <section aria-label="Security posture" className="ds-card" style={{ padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <h2 className="ds-card-title">Security posture</h2>
        <span style={{ fontSize: 12, fontWeight: 500, color: band.fg, background: band.bg, borderRadius: 6, padding: '3px 8px' }}>{band.label}</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
        <span className="ds-num" style={{ fontSize: 40, fontWeight: 600, letterSpacing: '-0.03em', lineHeight: 1 }}>{score}</span>
        <span style={{ fontSize: 13, color: 'var(--ds-text-3)' }}>out of 100</span>
      </div>
      <div role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={score} aria-label="Security posture score"
        style={{ height: 6, borderRadius: 999, background: 'var(--ds-muted)', overflow: 'hidden' }}>
        <div style={{ width: `${score}%`, height: '100%', borderRadius: 999, background: band.bar }} />
      </div>
      <div className="ds-caption">Based on rule coverage, enforcement strength and the weekly violation trend.</div>
      <div style={{ display: 'flex', flexDirection: 'column', borderTop: '1px solid var(--ds-hairline)' }}>
        {factors.map((f, i) => (
          <div key={f.name} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 0', borderBottom: i < factors.length - 1 ? '1px solid var(--ds-hairline)' : 0 }}>
            <StatusDot status={f.status} />
            <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
              <span style={{ fontSize: 13, fontWeight: 500 }}>{f.name}</span>
              <span className="ds-caption">{f.caption}</span>
            </div>
            <span className="ds-num" style={{ fontSize: 13, fontWeight: 600 }}>{f.value}</span>
          </div>
        ))}
      </div>
      <Link to="/rules" className="ds-link" style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <span>Review recommendations</span>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
      </Link>
    </section>
  )
}
