// Enforcement action chip. Colour plus the action name as text.
const ACTIONS = {
  warn:       { label: 'Warn',   bg: 'var(--ds-warn-bg)',   fg: 'var(--ds-warn-fg)' },
  redact:     { label: 'Redact', bg: 'var(--ds-redact-bg)', fg: 'var(--ds-redact-fg)' },
  hard_block: { label: 'Block',  bg: 'var(--ds-block-bg)',  fg: 'var(--ds-block-fg)' },
  silent_log: { label: 'Log',    bg: 'var(--ds-muted)',     fg: 'var(--ds-text-2)' },
}

export default function ActionChip({ action }) {
  const a = ACTIONS[action] ?? { label: action, bg: 'var(--ds-muted)', fg: 'var(--ds-text-2)' }
  return (
    <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', borderRadius: 6, padding: '3px 8px', justifySelf: 'start', background: a.bg, color: a.fg, whiteSpace: 'nowrap' }}>
      {a.label}
    </span>
  )
}
