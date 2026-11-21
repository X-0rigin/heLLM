import { useEffect, useRef } from 'react'

// Modal dialog: backdrop rgba(21,32,26,0.45), 14px radius, header with title and
// helper, scrolling body, footer on #FAFBFA. Escape and the close button call
// onClose; focus moves into the dialog and returns to the opener afterwards.
export default function Dialog({ title, helper, onClose, footer, width = 600, children }) {
  const panel = useRef(null)
  const titleId = useRef(`dlg-${Math.random().toString(36).slice(2)}`).current

  useEffect(() => {
    const opener = document.activeElement
    const first = panel.current?.querySelector('input, select, textarea, button:not([data-close])')
    first?.focus()
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); opener?.focus?.() }
  }, [onClose])

  return (
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
      style={{ position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(21,32,26,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId}
        style={{ width, maxWidth: '100%', maxHeight: 'calc(100vh - 48px)', background: 'var(--ds-surface)', borderRadius: 14, boxShadow: '0 24px 60px rgba(21,32,26,0.28)', display: 'flex', flexDirection: 'column', overflow: 'hidden', color: 'var(--ds-ink)', fontSize: 14, lineHeight: 1.45 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, padding: '20px 24px 16px', borderBottom: '1px solid var(--ds-hairline)' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <h2 id={titleId} style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>{title}</h2>
            {helper && <span className="ds-caption">{helper}</span>}
          </div>
          <button type="button" data-close onClick={onClose} aria-label="Close" className="ds-ibtn">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <div style={{ padding: '20px 24px', overflowY: 'auto' }}>{children}</div>
        {footer && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '14px 24px', borderTop: '1px solid var(--ds-hairline)', background: 'var(--ds-subtle)', flexWrap: 'wrap' }}>
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}
