// One row of a horizontal bar list: label with colour dot, count and share, 6px meter.
export default function BarListRow({ label, color, count, share, width }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 13 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 500 }}>
          <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: color }} />{label}
        </span>
        <span className="ds-num" style={{ color: 'var(--ds-text-2)' }}>
          {count} <span style={{ color: 'var(--ds-text-4)' }}>· {share}</span>
        </span>
      </div>
      <div style={{ height: 6, borderRadius: 999, background: 'var(--ds-muted)', overflow: 'hidden' }}>
        <div style={{ height: '100%', borderRadius: 999, background: color, width }} />
      </div>
    </div>
  )
}
