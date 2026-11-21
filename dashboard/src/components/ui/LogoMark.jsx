// The heLLM mark on a dark tile. hellm-logo.svg is a 1024px canvas; the
// viewBox crops it to the mark.
export default function LogoMark({ size = 32, tile = 'var(--ds-ink)', radius = 8 }) {
  return (
    <div style={{ width: size, height: size, borderRadius: radius, background: tile, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flex: 'none' }}>
      <svg viewBox="240 340 610 337" width={Math.round(size * 0.8)} height={Math.round(size * 0.47)} role="img" aria-label="heLLM">
        <image href="/hellm-logo.svg" x="0" y="0" width="1024" height="1024" />
      </svg>
    </div>
  )
}
