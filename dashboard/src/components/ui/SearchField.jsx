import { forwardRef } from 'react'

// 320px search input with a "/" shortcut hint. The label is visually hidden.
const SearchField = forwardRef(function SearchField({ id, label, showKbd = true, ...rest }, ref) {
  return (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center', width: 320, maxWidth: '100%' }}>
      <label htmlFor={id} className="ds-sr-only">{label}</label>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8A938E" strokeWidth="2" strokeLinecap="round" style={{ position: 'absolute', left: 12 }}>
        <circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4-4" />
      </svg>
      <input ref={ref} id={id} type="search" className="ds-search" {...rest} />
      {showKbd && <span className="ds-kbd" aria-hidden="true">/</span>}
    </div>
  )
})

export default SearchField
