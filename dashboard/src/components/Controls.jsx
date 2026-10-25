// Small form controls shared by Settings and Carry access.

export function Toggle({ checked, onChange, disabled = false }) {
  return (
    <button
      type="button" role="switch" aria-checked={checked} disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className="relative flex-shrink-0 transition-colors duration-200"
      style={{
        width: 36, height: 20, borderRadius: 10, cursor: disabled ? 'not-allowed' : 'pointer', border: 'none',
        background: checked ? 'var(--accent)' : 'var(--border-input)',
        outline: 'none', opacity: disabled ? 0.6 : 1,
      }}
    >
      <span style={{
        position: 'absolute', top: 2,
        left: checked ? 18 : 2,
        width: 16, height: 16, borderRadius: '50%',
        background: '#fff', transition: 'left 0.2s ease',
        boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
      }} />
    </button>
  )
}

export function SegmentedPills({ options, value, onChange }) {
  return (
    <div className="flex gap-1 p-1 rounded-lg"
         style={{ background: 'var(--bg-input)', border: '1px solid var(--border-input)', width: 'fit-content' }}>
      {options.map(opt => (
        <button
          key={opt.value} type="button"
          onClick={() => onChange(opt.value)}
          className="px-3 py-1 rounded-md text-xs font-medium transition-all"
          style={value === opt.value
            ? { background: 'var(--accent)', color: 'var(--on-accent)' }
            : { background: 'transparent', color: 'var(--t3)' }
          }
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}

export function Toast({ message, type }) {
  return (
    <div
      className="fixed bottom-6 right-6 z-[9999] px-4 py-3 rounded-lg text-sm font-medium text-white animate-slide-up"
      style={{ background: type === 'success' ? '#10b981' : '#ef4444', boxShadow: '0 4px 20px rgba(0,0,0,0.25)', maxWidth: 360 }}
    >
      {message}
    </div>
  )
}

export function SectionHeading({ children }) {
  return (
    <h3
      className="text-[11px] uppercase tracking-widest font-semibold pb-3 mb-5"
      style={{ color: 'var(--t3)', borderBottom: '1px solid var(--border)' }}
    >
      {children}
    </h3>
  )
}
