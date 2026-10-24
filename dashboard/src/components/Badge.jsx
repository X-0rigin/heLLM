import { BADGE_COLORS, BADGE_LABELS } from '../lib/colors'

export default function Badge({ value, className = '' }) {
  const s     = BADGE_COLORS[value] || BADGE_COLORS.default
  const label = BADGE_LABELS[value] || value

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium
                  border tracking-wide uppercase ${className}`}
      style={{ background: s.bg, color: s.color, borderColor: s.border, fontFamily: 'JetBrains Mono, monospace' }}
    >
      {label}
    </span>
  )
}
