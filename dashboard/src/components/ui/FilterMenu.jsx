import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'

// "Label: value" button opening a menu of options. options: [[value, label]],
// the first being the unfiltered "all" choice.
export default function FilterMenu({ label, value, options, onChange }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])
  const current = options.find(([v]) => v === value) ?? options[0]
  const active = value !== options[0][0]
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" className={`ds-btn${active ? ' filter-on' : ''}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <span>{label}: {active ? current[1] : 'all'}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div className="ds-menu" role="menu" style={{ left: 0, right: 'auto', maxHeight: 320, overflowY: 'auto', minWidth: 180 }}>
          {options.map(([v, l]) => (
            <button key={v || 'all'} type="button" role="menuitemradio" aria-checked={v === value} className={v === value ? 'on' : ''}
              onClick={() => { onChange(v); setOpen(false) }}>{l}</button>
          ))}
        </div>
      )}
    </div>
  )
}
