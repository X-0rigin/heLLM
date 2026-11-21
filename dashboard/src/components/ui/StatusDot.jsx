const COLOR = { ok: 'var(--ds-ok)', watch: 'var(--ds-warn-bar)', attention: 'var(--ds-block-bar)' }
const LABEL = { ok: 'Healthy', watch: 'Watch', attention: 'Needs attention' }

// status: 'ok' | 'watch' | 'attention'. Carries a text label for screen readers.
export default function StatusDot({ status = 'ok', size = 8 }) {
  return (
    <span role="img" aria-label={LABEL[status]}
      style={{ width: size, height: size, borderRadius: 999, background: COLOR[status], flex: 'none', display: 'inline-block' }} />
  )
}
