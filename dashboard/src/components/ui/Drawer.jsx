import { useEffect, useRef } from 'react'

// Right-hand panel over a rgba(21,32,26,0.45) backdrop, full height. Escape and
// a backdrop click call onClose; focus moves in on open and back to the opener
// on close. `header` and `footer` are rendered as given; the body scrolls.
export default function Drawer({ labelledBy, onClose, header, footer, width = 560, children }) {
  const panel = useRef(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const opener = document.activeElement
    panel.current?.focus()
    const onKey = (e) => { if (e.key === 'Escape') onCloseRef.current() }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); opener?.focus?.() }
  }, [])

  return (
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
      style={{ position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(21,32,26,0.45)', display: 'flex', justifyContent: 'flex-end' }}>
      <aside ref={panel} role="dialog" aria-modal="true" aria-labelledby={labelledBy} tabIndex={-1}
        style={{ width, maxWidth: '100vw', height: '100%', boxSizing: 'border-box', background: 'var(--ds-surface)', boxShadow: '-16px 0 48px rgba(21,32,26,0.22)', display: 'flex', flexDirection: 'column', color: 'var(--ds-ink)', fontSize: 14, lineHeight: 1.45, outline: 'none' }}>
        <div style={{ borderBottom: '1px solid var(--ds-hairline)' }}>{header}</div>
        <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 22 }}>{children}</div>
        {footer && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '14px 24px', borderTop: '1px solid var(--ds-hairline)', background: 'var(--ds-subtle)', flexWrap: 'wrap' }}>
            {footer}
          </div>
        )}
      </aside>
    </div>
  )
}
