import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, X } from 'lucide-react'

// Multi-select of groups as removable chips plus an Add menu. With no groups in
// the org it renders the disabled field with a "Create a group" link.
export default function GroupChips({ id, groups, value, onChange }) {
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

  if (!groups.length) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, height: 40, boxSizing: 'border-box', border: '1px solid var(--ds-control)', borderRadius: 8, background: 'var(--ds-subtle)', padding: '0 12px' }}>
        <input id={id} disabled placeholder="No groups exist yet" style={{ flex: 1, minWidth: 0, border: 0, outline: 'none', background: 'transparent', font: '400 13px Inter, system-ui, sans-serif', padding: 0 }} />
        <Link to="/groups" className="ds-link" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>Create a group</Link>
      </div>
    )
  }
  const chosen = groups.filter(g => value.has(g.id))
  const rest = groups.filter(g => !value.has(g.id))
  const set = (gid, on) => { const n = new Set(value); on ? n.add(gid) : n.delete(gid); onChange(n) }
  return (
    <div className="ds-chip-box" style={{ position: 'relative', cursor: 'default' }} ref={ref}>
      {chosen.map(g => (
        <span key={g.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, background: 'var(--ds-muted)', borderRadius: 6, padding: '2px 4px 2px 8px' }}>
          {g.name}
          <button type="button" aria-label={`Remove ${g.name}`} onClick={() => set(g.id, false)} style={{ border: 0, background: 'transparent', cursor: 'pointer', display: 'inline-flex', color: 'var(--ds-text-3)', padding: 2 }}><X size={12} /></button>
        </span>
      ))}
      {rest.length > 0 && (
        <button id={id} type="button" className="ds-btn sm" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)} style={{ height: 26 }}>
          <Plus size={13} aria-hidden="true" />Add group
        </button>
      )}
      {chosen.length === 0 && <span className="ds-caption">No groups</span>}
      {open && (
        <div className="ds-menu" role="menu" style={{ left: 0, right: 'auto', maxHeight: 220, overflowY: 'auto' }}>
          {rest.map(g => <button key={g.id} type="button" role="menuitem" onClick={() => { set(g.id, true); setOpen(false) }}>{g.name}</button>)}
        </div>
      )}
    </div>
  )
}
