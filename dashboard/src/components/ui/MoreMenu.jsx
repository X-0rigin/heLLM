import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MoreHorizontal } from 'lucide-react'

// Row "more actions" menu. Rendered in a portal with fixed positioning so a
// table card's overflow can never clip it; opens upward when there is not
// enough room below the button.
// items: [{ label, onSelect, danger?, hidden? }]
export default function MoreMenu({ label, items, minWidth = 170 }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const button = useRef(null)
  const menu = useRef(null)
  const shown = items.filter(i => !i.hidden)

  useLayoutEffect(() => {
    if (!open || !button.current) return
    const r = button.current.getBoundingClientRect()
    const height = menu.current?.offsetHeight ?? shown.length * 32 + 8
    const below = window.innerHeight - r.bottom
    const up = below < height + 8 && r.top > below
    setPos({ right: Math.max(8, window.innerWidth - r.right), ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) })
  }, [open, shown.length])

  useEffect(() => {
    if (!open) return
    const close = (e) => { if (!menu.current?.contains(e.target) && !button.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus() } }
    const dismiss = () => setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    window.addEventListener('scroll', dismiss, true)
    window.addEventListener('resize', dismiss)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
      window.removeEventListener('scroll', dismiss, true)
      window.removeEventListener('resize', dismiss)
    }
  }, [open])

  if (!shown.length) return null
  return (
    <>
      <button ref={button} type="button" className="ds-ibtn" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <MoreHorizontal size={16} />
      </button>
      {open && createPortal(
        <div ref={menu} className="ds-menu" role="menu"
          style={{ position: 'fixed', top: pos?.top ?? 'auto', bottom: pos?.bottom ?? 'auto', right: pos?.right ?? 0, left: 'auto', minWidth, zIndex: 90, visibility: pos ? 'visible' : 'hidden' }}>
          {shown.map(i => (
            <button key={i.label} type="button" role="menuitem" className={i.danger ? 'danger' : undefined}
              onClick={() => { setOpen(false); i.onSelect() }}>{i.label}</button>
          ))}
        </div>,
        document.body,
      )}
    </>
  )
}
