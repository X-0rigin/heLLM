import { useState, useEffect, useRef } from 'react'
import { ChevronUp, ChevronDown, ChevronsUpDown, Filter } from 'lucide-react'

export function SortIcon({ col, sortCol, sortDir }) {
  if (sortCol !== col) return <ChevronsUpDown size={11} style={{ opacity: 0.35, marginLeft: 3, flexShrink: 0 }} />
  return sortDir === 'asc'
    ? <ChevronUp   size={11} style={{ color: '#2563eb', marginLeft: 3, flexShrink: 0 }} />
    : <ChevronDown size={11} style={{ color: '#2563eb', marginLeft: 3, flexShrink: 0 }} />
}

export function ColFilter({ options, value, onChange }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    function h(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  const active = !!value
  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-flex' }} onClick={e => e.stopPropagation()}>
      <button
        onClick={() => setOpen(v => !v)}
        title="Filter"
        style={{
          background:   active ? 'rgba(37,99,235,0.12)' : 'transparent',
          border:       active ? '1px solid rgba(37,99,235,0.3)' : '1px solid transparent',
          borderRadius: 4, padding: '1px 4px', cursor: 'pointer',
          display: 'flex', alignItems: 'center',
          color: active ? '#2563eb' : 'var(--t5)',
          transition: 'all 0.15s', marginLeft: 4,
        }}
        onMouseEnter={e => { if (!active) e.currentTarget.style.borderColor = 'var(--border-input)' }}
        onMouseLeave={e => { if (!active) e.currentTarget.style.borderColor = 'transparent' }}
      >
        <Filter size={9} />
      </button>
      {open && (
        <div style={{
          position: 'absolute', top: '120%', left: 0, zIndex: 300,
          background: 'var(--bg-card)', border: '1px solid var(--border)',
          borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.15)',
          minWidth: 140, padding: 4,
        }}>
          {options.map(opt => (
            <button key={opt.value} onClick={() => { onChange(opt.value); setOpen(false) }}
              style={{
                width: '100%', textAlign: 'left', padding: '6px 10px',
                fontSize: 12, border: 'none', cursor: 'pointer', borderRadius: 5,
                background: value === opt.value ? 'rgba(37,99,235,0.08)' : 'transparent',
                color: value === opt.value ? '#2563eb' : 'var(--t2)',
                transition: 'background 0.1s',
              }}
              onMouseEnter={e => { if (value !== opt.value) e.currentTarget.style.background = 'var(--bg-hover)' }}
              onMouseLeave={e => { if (value !== opt.value) e.currentTarget.style.background = 'transparent' }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
