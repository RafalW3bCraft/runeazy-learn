import { boardPoint, type PartShape, type Point, type StoryPart } from '@runeazy/learn-content/lessons/explain/storyboardModel'
import { surfacePolygon } from './Surfaces'

function Symbol({ shape }: { shape: PartShape }) {
  switch (shape) {
    case 'browser': return <><rect x="-18" y="-15" width="36" height="29" rx="3" /><path d="M-18 -7H18 M-12 -11h2m4 0h2m4 0h2 M-10 2h20m-20 5h13" /></>
    case 'lookup': return <><circle cx="-4" cy="-4" r="12" /><path d="M-16 -4H8 M-4 -16c-6 6-6 18 0 24m0-24c5 4 6 11 3 16m10 10 8 8m-14-4a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z" /></>
    case 'cache': return <><rect x="-17" y="-12" width="34" height="22" rx="4" /><path d="M-12 15h24M2-8l-7 8h9l-6 7" /></>
    case 'database': return <><ellipse cy="-10" rx="15" ry="6" /><path d="M-15 -10v20c0 3 7 6 15 6s15-3 15-6v-20M-15 0c0 3 7 6 15 6s15-3 15-6" /></>
    case 'identity': return <><rect x="-16" y="-12" width="32" height="25" rx="3" /><circle cx="-7" cy="-2" r="4" /><path d="M-13 8c0-5 12-5 12 0M4 -4h7M4 2h7" /></>
    case 'shield': return <><path d="M0-17 15-11v10Q15 10 0 17-15 10-15-1v-10Z" /><path d="m-7-1 5 5 9-9" /></>
    case 'router': return <><rect x="-17" y="-17" width="34" height="34" rx="7" /><path d="M-10-5h18m-5-5 5 5-5 5M10 6H-8m5-5-5 5 5 5" /></>
    case 'user': return <><circle cy="-8" r="7" /><path d="M-14 15v-3a10 10 0 0 1 10-10h8a10 10 0 0 1 10 10v3Z" /></>
    case 'worker': return <><rect x="-17" y="-13" width="34" height="26" rx="4" /><path d="m-9 -5 5 5-5 5M1 5h8" /></>
    case 'service': return <><rect x="-16" y="-16" width="32" height="14" rx="3" /><rect x="-16" y="2" width="32" height="14" rx="3" /><path d="M-10 -9h12m-12 18H2 M10 -9h1m-1 18h1" /></>
    case 'queue': return <><rect x="-20" y="-11" width="40" height="22" rx="5" /><path d="M-7 -11V11M7 -11V11M-15 -3h3m10 0h3" /></>
    case 'pin': return <><path d="M0 17s-13-12-13-20a13 13 0 1 1 26 0C13 5 0 17 0 17Z" /><circle cy="-3" r="4" /></>
    case 'chip': return <><rect x="-12" y="-12" width="24" height="24" rx="3" /><rect x="-5" y="-5" width="10" height="10" rx="1" /><path d="M-6 -12v-5m6 5v-5m6 5v-5M-6 12v5m6-5v5m6-5v5M-12 -6h-5m5 6h-5m5 6h-5m29-12h5m-5 6h5m-5 6h5" /></>
    case 'memory': return <><rect x="-20" y="-8" width="40" height="16" rx="2" /><path d="M-13 -4v7m8-7v7m9-7v7m8-7v7M-14 8v4m7-4v4m7-4v4m7-4v4m7-4v4" /></>
    case 'drive': return <><rect x="-16" y="-12" width="32" height="24" rx="4" /><circle r="6" /><path d="M-10 7h2m16 0h2" /></>
    case 'port': return <><path d="M-16 -12H16V9H7V14H-7V9H-16Z M-7 -7v6m7-6v6m7-6v6" /></>
    case 'slot': return <><rect x="-17" y="-12" width="34" height="24" rx="3" strokeDasharray="4 3" /><path d="M-6 0H6M0 -6V6" /></>
  }
}

function packageSize(shape: PartShape): Point {
  if (shape === 'memory') return [54, 22]
  if (shape === 'chip') return [41, 40]
  return [38, 30]
}

function Package({ part, turn }: { part: StoryPart; turn: number }) {
  const [x, y] = part.at
  const [w, h] = packageSize(part.shape)
  const corners: Point[] = [[x - w, y - h], [x + w, y - h], [x + w, y + h], [x - w, y + h]]
  const depth = part.shape === 'chip' ? 26 : 14
  return <>
    {corners.map((a, index) => {
      const b = corners[(index + 1) % corners.length]
      const [ax] = boardPoint(a, turn)
      const [bx] = boardPoint(b, turn)
      if (bx >= ax) return null
      const side = [boardPoint(a, turn), boardPoint(b, turn), boardPoint(b, turn, depth), boardPoint(a, turn, depth)]
      return <polygon key={index} points={side.map(p => p.join(',')).join(' ')} className="vs-package-side" />
    })}
    <polygon points={surfacePolygon(corners, turn, depth)} className="vs-package-top" />
    <polygon points={surfacePolygon(corners.map(([a, b]) => [x + (a - x) * .70, y + (b - y) * .61]), turn, depth)} className="vs-package-print" />
  </>
}

export function Part({ part, point: [x, y], elevated, turn, active, state }: {
  part: StoryPart
  point: Point
  elevated: boolean
  turn: number
  active: boolean
  state?: { text: string; tone?: string }
}) {
  return <g className="vs-part" data-active={active} data-tone={state?.tone}>
    {elevated && <Package part={part} turn={turn} />}
    <g transform={`translate(${x} ${y})`}>
      {!elevated && <>
        <rect x="-37" y="-29" width="74" height="58" rx="11" className="vs-node" />
        <g className="vs-symbol"><Symbol shape={part.shape} /></g>
      </>}
      <text y={elevated ? 44 : 50} textAnchor="middle" className="vs-part-label">{part.label}</text>
      {state && <text key={state.text} y={elevated ? 65 : 70} textAnchor="middle" className="vs-part-state xv-pop">{state.text}</text>}
    </g>
  </g>
}
