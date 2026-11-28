import { statKey } from '@runeazy/learn-engine/lib/metrics'
import { useAppStore } from '../../store/useAppStore'
import { LIVE, useLandingMove } from './liveCaching'

/** Samples a second in the store's history (lib/metrics: 2 Hz), and the window drawn: the last 30 s. */
const RATE = 2
const WINDOW = 30 * RATE

/**
 * A Watch chart of the live system under the landing page (Guided, DESIGN 7): the last 30 s of one number, the
 * moment of the move as a dashed line with the window since then on the wash, and the value now as a dot.
 */
export function LiveChart({ node, label }: { node: string; label: string }) {
  const history = useAppStore((s) => (s.lessonId === LIVE ? s.history[statKey({ node, label })] : undefined))
  const at = useLandingMove((m) => m.at)
  const values = (history ?? []).slice(-WINDOW)
  if (values.length < 2) return <div className="chartbox lp-chart-wait">The numbers are starting.</div>
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const span = hi - lo || 1
  const x = (i: number) => (i / (WINDOW - 1)) * 320
  const off = WINDOW - values.length
  const y = (v: number) => 36 - ((v - lo) / span) * 32
  const points = values.map((v, i) => `${x(i + off).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  // Where the move is in the window: counted back from now in samples.
  const back = at === null ? undefined : Math.round(((Date.now() - at) / 1000) * RATE)
  const move = back !== undefined && back < WINDOW ? x(WINDOW - 1 - back) : undefined
  const last = values[values.length - 1]
  return (
    <div className="chartbox">
      <svg className="chart" viewBox="0 0 320 40" preserveAspectRatio="none" aria-hidden>
        {move !== undefined && <rect className="band" x={move} y={0} width={320 - move} height={40} />}
        <line className="axis" x1={0} y1={39.5} x2={320} y2={39.5} />
        {move !== undefined && <line className="ev" x1={move} y1={0} x2={move} y2={40} />}
        <polyline className="ln" points={points} />
      </svg>
      <i className="dot" style={{ top: `${(16 + (y(last) / 40) * 44).toFixed(1)}px` }} />
      <span className="cl is-l">30 s ago</span>
      {move !== undefined && (
        <span className="cl is-e" style={{ right: `calc(${(100 - (move / 320) * 100).toFixed(1)}% + 8px)` }}>
          moved here
        </span>
      )}
      <span className="cl is-r">now</span>
    </div>
  )
}
