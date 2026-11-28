import { getTech } from '@runeazy/learn-engine/tech'

/** A product's logo as an app-icon tile: brand colour background, glyph on top. */
export function TechIcon({ id, size = 20 }: { id: string | undefined; size?: number }) {
  const tech = getTech(id)
  if (!tech) return null
  return (
    <span
      className="tech-icon"
      style={{ width: size, height: size, background: tech.color, borderRadius: size * 0.26 }}
      role="img"
      aria-label={tech.name}
      title={tech.name}
    >
      <svg viewBox="0 0 24 24" width={size * 0.62} height={size * 0.62} aria-hidden>
        <path d={tech.path} fill={tech.ink} />
      </svg>
    </span>
  )
}
