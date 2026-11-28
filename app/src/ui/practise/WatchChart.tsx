import { linePoints, moveAt, type Sample } from '@runeazy/learn-engine/lib/loop'

const W = 320
const H = 40
const SECONDS = 30

/**
 * The Guided Watch chart (DESIGN.md 7, Watch item): the last 30 s of a live number, the window since the move on the
 * Watch wash, the move marked by a dashed line and named in a row above the plot ("you moved Cache size"), the time
 * below it. Nothing is drawn through text.
 */
export function WatchChart({ name, samples, end, move, percent, phone }: { name: string; samples: Sample[]; end: number; move?: { t: number; label: string }; percent?: boolean; phone?: boolean }) {
  const values = samples.map((s) => s.v)
  let lo = Math.min(...values)
  let hi = Math.max(...values)
  if (!values.length) [lo, hi] = [0, 1]
  if (hi - lo < 1e-6) [lo, hi] = [lo - 1, hi + 1]
  const pad = (hi - lo) * 0.15
  const boundedPercent = percent && values.every((v) => v >= 0 && v <= 100)
  const scale = boundedPercent ? { min: 0, max: 100 } : { min: lo - pad, max: hi + pad }
  const h = phone ? 26 : H
  const pts = linePoints(samples, end, SECONDS, scale, phone ? 150 : W, h)
  const w = phone ? 150 : W
  const f = moveAt(move?.t, end, SECONDS)
  const mx = f === undefined ? undefined : f * w
  const last = samples[samples.length - 1]
  const lastY = last ? h - ((last.v - scale.min) / (scale.max - scale.min)) * h : h / 2
  const label = `${name}, last 30 seconds${boundedPercent ? ', scale 0 to 100 percent' : ''}`
  const change = f !== undefined && move ? `${move.label} · ${Math.round(end - move.t)} s ago` : move ? 'Change outside this window' : 'No change yet'
  if (phone)
    return (
      <>
        <svg className="pch" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label={label}>
          {mx !== undefined && <rect className="band" x={mx} y={0} width={w - mx} height={h} />}
          <line className="ax" x1={0} y1={h - 0.5} x2={w} y2={h - 0.5} />
          {mx !== undefined && <line className="ev" x1={mx} y1={0} x2={mx} y2={h} />}
          <polyline className="ln" points={pts} />
        </svg>
        <span className="pch-t" aria-hidden>
          <span>30 s</span>
          {f !== undefined && (
            <span className="mv" style={{ left: `${(Math.min(Math.max(f, 0.24), 0.64) * 100).toFixed(0)}%` }}>
              moved
            </span>
          )}
          <span>now</span>
        </span>
      </>
    )
  return (
    <figure className="chartbox watch-history">
      <figcaption>{change}</figcaption>
      <div className="cwrap">
        <svg className="chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label}>
          {mx !== undefined && <rect className="band" x={mx} y={0} width={W - mx} height={H} />}
          <line className="axis" x1={0} y1={H - 0.5} x2={W} y2={H - 0.5} />
          {mx !== undefined && <line className="ev" x1={mx} y1={0} x2={mx} y2={H} />}
          <polyline className="ln" points={pts} />
        </svg>
        {last && <i className="dot" style={{ top: `${((lastY / H) * 100).toFixed(1)}%` }} />}
      </div>
      <div className="watch-time"><span>30 s ago</span>{boundedPercent && <span>0–100%</span>}<span>now</span></div>
    </figure>
  )
}
