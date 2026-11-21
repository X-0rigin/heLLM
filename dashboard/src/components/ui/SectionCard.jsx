// Settings-style card: header band with title and one-line description, then
// the body. `danger` gives the red Data and reset treatment.
export default function SectionCard({ id, title, sub, right, danger, children }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="ds-card" style={{ overflow: 'hidden', scrollMarginTop: 72, borderColor: danger ? '#F0C9C9' : undefined }}>
      <div style={{ padding: '16px 22px', borderBottom: `1px solid ${danger ? '#F6DCDC' : 'var(--ds-hairline)'}`, background: danger ? '#FDF5F5' : undefined, display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <h2 id={`${id}-title`} className="ds-card-title" style={danger ? { color: 'var(--ds-block-fg)' } : undefined}>{title}</h2>
          <span style={{ fontSize: 12, color: danger ? '#7A4040' : 'var(--ds-text-3)' }}>{sub}</span>
        </div>
        {right}
      </div>
      {children}
    </section>
  )
}
