import type { Explainer } from '../types'
import { useIsPhone } from '@runeazy/learn-engine/stage/useIsPhone'

/** Places on the ring, in degrees clockwise from the top (0 to 360, as a hash would give them). */
const NODES = [
  { id: 'A', at: 40 },
  { id: 'B', at: 160 },
  { id: 'C', at: 280 },
]
const NEW = { id: 'D', at: 220 }
export const RING_KEYS = [10, 30, 65, 100, 135, 150, 175, 200, 215, 250, 300, 340].map((at, i) => ({ id: `k${i + 1}`, at }))

/** The node a key belongs to: the first one clockwise from it (wrapping past the top). */
export function owner(at: number, nodes: { id: string; at: number }[]): string {
  const sorted = [...nodes].sort((a, b) => a.at - b.at)
  return (sorted.find((n) => n.at >= at) ?? sorted[0]).id
}

const CX = 300
const CY = 205
const R = 150
const point = (deg: number, r = R) => {
  const a = ((deg - 90) * Math.PI) / 180
  return { x: CX + r * Math.cos(a), y: CY + r * Math.sin(a) }
}
const TONE: Record<string, string> = { A: 'is-a', B: 'is-b', C: 'is-c', D: 'is-d' }

function View({ step }: { step: number }) {
  const phone = useIsPhone()
  // 0 ring · 1 nodes · 2 keys and owners · 3 add D · 4 what moved · 5 virtual nodes
  const nodes = step >= 3 ? [...NODES, NEW] : NODES
  const virtual = step >= 5
  const positions = nodes.flatMap(n =>
    (virtual ? [n.at, (n.at + 100) % 360, (n.at + 200) % 360] : [n.at])
      .map((at, replica) => ({ id: n.id, at, replica })),
  )
  const before = new Map(RING_KEYS.map((k) => [k.id, owner(k.at, NODES)]))
  const movedKeys = RING_KEYS.filter((k) => owner(k.at, [...NODES, NEW]) !== before.get(k.id))
  const counts = nodes.map((n) => ({ id: n.id, keys: RING_KEYS.filter((k) => owner(k.at, positions) === n.id).length }))
  const movement = `${movedKeys.length} of ${RING_KEYS.length} keys moved from C to D.`
  const drawing = (
    <svg viewBox={phone ? '95 0 410 400' : '0 0 800 400'} className="xv" role="img" aria-label="Keys and nodes on a hash ring">
      <circle cx={CX} cy={CY} r={R} className="xv-ring" />
      {step === 0 &&
        [0, 90, 180, 270].map((d) => {
          const p = point(d, R + 22)
          return (
            <text key={d} x={p.x} y={p.y + 5} textAnchor="middle" className="xv-small">
              {d}
            </text>
          )
        })}
      {step === 0 && (
        <path d={`M ${point(20, R - 24).x} ${point(20, R - 24).y} A ${R - 24} ${R - 24} 0 0 1 ${point(70, R - 24).x} ${point(70, R - 24).y}`} className="xv-arrow" markerEnd="url(#xv-rhead)" />
      )}
      {step >= 2 &&
        RING_KEYS.map((k) => {
          const p = point(k.at, virtual ? R - 27 : R)
          const who = owner(k.at, positions)
          const hot = step >= 4 && !virtual && movedKeys.some((m) => m.id === k.id)
          return (
            <g key={k.id}>
              <circle cx={p.x} cy={p.y} r={hot ? 11 : 8} className={`xv-dot ${TONE[who]} ${hot ? 'is-hot' : ''}`} />
              {hot && (
                <text x={point(k.at, R - 28).x} y={point(k.at, R - 28).y + 4} textAnchor="middle" className="xv-small">
                  {k.id}
                </text>
              )}
            </g>
          )
        })}
      {step >= 1 &&
        positions.map(({ id, at, replica }) => {
          const p = point(at)
          const size = replica ? 28 : 40
          return (
            <g key={`${id}${replica}`} className="xv-pop">
              <rect x={p.x - size / 2} y={p.y - size / 2} width={size} height={size} rx={6} className={`xv-node ${TONE[id]} ${id === 'D' && step === 3 ? 'is-new' : ''}`} />
              <text x={p.x} y={p.y + (replica ? 5 : 6)} textAnchor="middle" className={replica ? 'xv-small xv-on' : 'xv-label xv-strong xv-on'}>
                {id}
              </text>
            </g>
          )
        })}
      {!phone && step >= 2 && (
        <g>
          <text x={520} y={110} className="xv-label xv-strong">
            Keys on each node
          </text>
          {counts.map((c, i) => (
            <g key={c.id}>
              <rect x={520} y={128 + i * 40} width={28} height={28} rx={5} className={`xv-node ${TONE[c.id]}`} />
              <text x={534} y={147 + i * 40} textAnchor="middle" className="xv-small xv-on">
                {c.id}
              </text>
              <rect x={560} y={134 + i * 40} width={c.keys * 18} height={16} rx={3} className={`xv-fill ${TONE[c.id]} xv-grow`} />
              <text x={566 + c.keys * 18} y={147 + i * 40} className="xv-small">
                {c.keys}
              </text>
            </g>
          ))}
          {step === 4 && (
            <text x={490} y={310} className="xv-miss">
              {movement}
            </text>
          )}
          {virtual && <text x={490} y={310} className="xv-small">Three ring positions per physical node.</text>}
        </g>
      )}
      <defs>
        <marker id="xv-rhead" viewBox="0 0 10 10" refX={8} refY={5} markerWidth={8} markerHeight={8} orient="auto">
          <path d="M0 0 L10 5 L0 10 z" className="xv-headfill" />
        </marker>
      </defs>
    </svg>
  )
  if (!phone) return drawing
  return <div className="mobile-detail is-single-diagram" role="group" aria-label="Consistent hash ring">
    {drawing}
    {step >= 2 && <ul className="shard-key-grid" aria-label="Keys on each node">
      {counts.map(({ id, keys }) => <li key={id}><strong>Node {id}</strong><span>{keys} keys</span></li>)}
    </ul>}
    {step === 4 && <p>{movement}</p>}
    {virtual && <p>Three ring positions per physical node.</p>}
  </div>
}

export const RING: Explainer = {
  kind: 'Ring',
  singleView: true,
  title: 'Consistent hashing on a ring',
  steps: [
    'Picture every hash value laid out around a circle, from 0 at the top round to 360. Clockwise is the only direction that matters.',
    'Each node is hashed onto the ring too: A at 40, B at 160, C at 280.',
    'Each key is placed by its hash and belongs to the first node clockwise from it. The colour shows the owner: everything from just after C round to A belongs to A, and so on.',
    'Add a fourth node, D, at 220. It lands between B and C.',
    'Only the keys between B and D change owner: they now meet D first going clockwise. Every other key stays exactly where it was. Compare with hash % N, where 9 of 12 moved.',
    'Now each physical node has three positions on the ring. Keys still use their first clockwise position. In larger systems, virtual nodes can spread ownership more evenly across the physical nodes.',
  ],
  View,
}
