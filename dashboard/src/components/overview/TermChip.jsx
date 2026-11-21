// Matched term: mono, muted fill, 1px border. Styled by .ds-term so links and
// buttons can wear the same chip.
export default function TermChip({ children, maxWidth = '100%' }) {
  return (
    <span className="ds-term" title={typeof children === 'string' ? children : undefined} style={{ maxWidth }}>
      {children}
    </span>
  )
}
