// The heLLM mark, drawn inline from the 64-unit geometry in
// assets/brand/LOGO.md. variant: 'tile' (ink tile, app icon), 'dark' (bare
// mark for dark surfaces), 'light' (bare mark for light surfaces).
const COLORS = {
  tile:  { shape: '#FFFFFF', star: '#2EB76A' },
  dark:  { shape: '#FFFFFF', star: '#2EB76A' },
  light: { shape: '#15201A', star: '#1F7A4A' },
}

export default function BrandMark({ variant = 'tile', size = 32, title = 'heLLM' }) {
  const c = COLORS[variant] ?? COLORS.tile
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" role="img" aria-label={title} style={{ display: 'block', flex: 'none' }}>
      {variant === 'tile' && <rect width="64" height="64" rx="14" fill="#15201A" />}
      <rect x="27" y="10" width="10" height="44" rx="5" transform="rotate(-20 32 32)" fill={c.shape} />
      <circle cx="20.5" cy="45.7" r="6" fill={c.shape} />
      <path d="M43.5 11.8v13M37.87 15.05l11.26 6.5M37.87 21.55l11.26-6.5" stroke={c.star} strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  )
}
