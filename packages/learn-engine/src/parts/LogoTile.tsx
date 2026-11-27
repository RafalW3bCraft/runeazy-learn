import { getTech } from '../tech'

/**
 * A product's logo on a small paper tile with a hair ring (base.css .ltile), in its brand colour, 18 to 26 px. A
 * company with no logo in simple-icons gets its initial on the tile.
 */
export function LogoTile({ tech, name, size = 20, mono }: { tech?: string; name: string; size?: number; mono?: boolean }) {
  const t = getTech(tech)
  const box = { width: size, height: size }
  return (
    <span className={mono ? 'ltile is-mono' : 'ltile'} style={box} aria-hidden>
      {t ? (
        <svg className="logo" viewBox="0 0 24 24" style={{ fill: mono ? 'var(--ink)' : t.mark, width: Math.round(size * 0.65), height: Math.round(size * 0.65) }}>
          <path d={t.path} />
        </svg>
      ) : (
        <b className="ltile-i">{name.trim().charAt(0).toUpperCase()}</b>
      )}
    </span>
  )
}
