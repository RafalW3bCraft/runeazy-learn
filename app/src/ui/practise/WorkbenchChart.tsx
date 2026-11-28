import { linePoints, moveAt, niceScale, type Sample } from '@runeazy/learn-engine/lib/loop'

const SECONDS = 60
const X0 = 30
const X1 = 394
const Y0 = 20
const Y1 = 80

/** The last minute of readings, with a labelled scale and a marker at the control change. */
export function WorkbenchChart({ name, samples, end, move, percent }: { name: string; samples: Sample[]; end: number; move?: { t: number; label: string }; percent?: boolean }) {
  // Keep a stable scale for bounded percentages while allowing utilisation above 100%.
  const values = samples.map((s) => s.v)
  const scale = percent && values.every((v) => v >= 0 && v <= 100) ? { min: 0, max: 100, ticks: [0, 50, 100] } : niceScale(values)
  const h = Y1 - Y0
  const w = X1 - X0
  const y = (v: number) => Y1 - ((v - scale.min) / (scale.max - scale.min || 1)) * h
  const pts = linePoints(samples, end, SECONDS, scale, w, h, X0, Y0)
  const f = moveAt(move?.t, end, SECONDS)
  const mx = f === undefined ? X1 : X0 + f * w
  const last = samples[samples.length - 1]
  const fmt = (v: number) => (Math.abs(v) >= 1000 ? `${v / 1000}k` : String(Number(v.toFixed(2))))
  return (
    <figure className="watch-history">
      <figcaption>{f !== undefined && move ? `${move.label} · ${Math.round(end - move.t)} s ago` : move ? 'Change outside this window' : 'No change yet'}</figcaption>
      <svg className="wchart" viewBox="0 10 400 86" role="img" aria-label={`${name}, last 60 seconds, scale ${fmt(scale.min)} to ${fmt(scale.max)}${percent ? ' percent' : ''}`}>
        {f !== undefined && <rect className="band" x={mx} y={Y0} width={X1 - mx} height={h} />}
        {scale.ticks.map((t) => (
          <g key={t}>
            <line className="g" x1={X0} y1={y(t)} x2={X1} y2={y(t)} />
            <text x={24} y={y(t) + 4} textAnchor="end">
              {fmt(t)}
            </text>
          </g>
        ))}
        <line className="ax" x1={X0} y1={Y1} x2={X1} y2={Y1} />
        {f !== undefined && (
          <>
            <line className="mv" x1={mx} y1={16} x2={mx} y2={Y1} />
            <path className="mvm" d={`M${mx - 4} 10h8l-4 6z`} />
          </>
        )}
        <polyline className="ln" points={pts} />
        {last && <circle className="now" cx={X1} cy={y(last.v)} r={3.5} />}
        <text x={X0} y={94} textAnchor="start">
          60 s ago
        </text>
        <text x={(X0 + X1) / 2} y={94} textAnchor="middle">
          30 s
        </text>
        <text x={X1} y={94} textAnchor="end">
          now
        </text>
      </svg>
    </figure>
  )
}
