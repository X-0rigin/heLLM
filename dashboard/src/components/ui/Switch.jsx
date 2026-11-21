// On/off switch: track accent when on, #CDD3CF when off, 16px knob.
export default function Switch({ checked, onChange, label, disabled = false }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
      onClick={() => onChange(!checked)}
      style={{ position: 'relative', width: 36, height: 20, borderRadius: 999, border: 0, padding: 0, flex: 'none',
        cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.6 : 1,
        background: checked ? 'var(--ds-accent)' : '#CDD3CF', transition: 'background 0.15s' }}>
      <span style={{ position: 'absolute', top: 2, left: checked ? 18 : 2, width: 16, height: 16, borderRadius: 999,
        background: '#FFFFFF', boxShadow: '0 1px 2px rgba(21,32,26,.25)', transition: 'left 0.15s' }} />
    </button>
  )
}
