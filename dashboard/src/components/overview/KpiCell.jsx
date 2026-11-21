// note: { text, tone: 'neutral' | 'positive' }. Deltas stay neutral grey.
export default function KpiCell({ label, value, note, caption }) {
  const positive = note?.tone === 'positive'
  return (
    <div className="ds-kpi">
      <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--ds-text-3)' }}>{label}</div>
      <div className="ds-num" style={{ fontSize: 30, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1 }}>{value}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--ds-text-3)', flexWrap: 'wrap' }}>
        {note && (
          <span className="ds-num" style={{ fontWeight: 500, borderRadius: 6, padding: '2px 7px', color: positive ? 'var(--ds-accent)' : 'var(--ds-text-2)', background: positive ? 'var(--ds-accent-soft)' : 'var(--ds-muted)' }}>
            {note.text}
          </span>
        )}
        {caption && <span>{caption}</span>}
      </div>
    </div>
  )
}
