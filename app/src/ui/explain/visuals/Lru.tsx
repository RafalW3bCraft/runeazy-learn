import type { Explainer } from '../types'
import { useIsPhone } from '@runeazy/learn-engine/stage/useIsPhone'

/** The requests, one a step after the first: what the cache is asked for. */
const ASKS = ['A', 'B', 'C', 'D', 'A', 'E', 'C', 'F']
const SIZE = 4

interface At {
  /** Most recent first. */
  order: string[]
  ask?: string
  hit?: boolean
  evicted?: string
}

/** The cache after `n` requests: replayed from empty, so every step is exactly what LRU does. */
export function lruAt(n: number): At {
  let order: string[] = []
  let last: At = { order }
  for (let i = 0; i < n && i < ASKS.length; i++) {
    const ask = ASKS[i]
    const hit = order.includes(ask)
    let evicted: string | undefined
    order = [ask, ...order.filter((k) => k !== ask)]
    if (order.length > SIZE) evicted = order.pop()
    last = { order, ask, hit, evicted }
  }
  return last
}

const SLOT = 132
const X0 = 136
const Y = 190

function View({ step }: { step: number }) {
  const phone = useIsPhone()
  const at = lruAt(Math.min(step, ASKS.length))
  if (phone) return <div className="mobile-detail is-single-diagram slot-detail" role="group" aria-label="An LRU cache of 4 slots">
    {at.ask && <p key={step} className="diagram-reveal">
      <strong>GET {at.ask}</strong> · {at.hit ? 'Hit' : 'Miss'}{at.evicted && ` · Evicted ${at.evicted}`}
    </p>}
    <h3>Most recent to least recent</h3>
    <ol className="cache-residents" aria-label="Cache slots, most recent first">
      {Array.from({ length: SIZE }, (_, index) => {
        const key = at.order[index]
        return <li key={index} data-tone={key && key === at.ask ? 'now' : undefined}>
          <strong key={key ?? 'empty'} className={key ? 'diagram-reveal' : undefined}>{key ?? '—'}</strong>
        </li>
      })}
    </ol>
    <p>Requests so far · {ASKS.slice(0, step).join(' ') || 'none'}</p>
  </div>
  const keys = ['A', 'B', 'C', 'D', 'E', 'F']
  return (
    <svg viewBox="0 0 800 400" className="xv" role="img" aria-label="An LRU cache of 4 slots">
      {/* The request coming in */}
      {at.ask && (
        <g className="xv-in" key={`ask-${step}`}>
          <rect x={330} y={36} width={140} height={44} rx={22} className="xv-chip" />
          <text x={400} y={64} textAnchor="middle" className="xv-label">
            GET {at.ask}
          </text>
          <text x={490} y={64} className={at.hit ? 'xv-hit' : 'xv-miss'}>
            {at.hit ? 'HIT: moves to the front' : at.evicted ? `MISS: full, ${at.evicted} goes` : 'MISS: stored at the front'}
          </text>
        </g>
      )}
      {/* The four slots */}
      <text x={X0 - 18} y={Y - 52} className="xv-small">
        most recent
      </text>
      <text x={X0 + SLOT * 3 + 118} y={Y - 52} textAnchor="end" className="xv-small">
        least recent: next to go
      </text>
      <line x1={X0} y1={Y - 40} x2={X0 + SLOT * 4 - 32} y2={Y - 40} className="xv-arrow" markerEnd="url(#xv-head)" />
      {Array.from({ length: SIZE }, (_, i) => (
        <rect key={i} x={X0 + i * SLOT} y={Y} width={100} height={100} rx={6} className={i === SIZE - 1 && at.order.length === SIZE ? 'xv-slot is-edge' : 'xv-slot'} />
      ))}
      {/* Each key, sliding to its place in the order */}
      {keys.map((k) => {
        const i = at.order.indexOf(k)
        const gone = at.evicted === k
        if (i < 0 && !gone) return null
        const x = gone ? X0 + SIZE * SLOT + 20 : X0 + i * SLOT
        const y = gone ? Y + 40 : Y
        return (
          <g key={k} className="xv-move" style={{ transform: `translate(${x}px, ${y}px)`, opacity: gone ? 0.9 : 1 }}>
            <rect width={100} height={100} rx={6} className={gone ? 'xv-key is-out' : k === at.ask ? 'xv-key is-now' : 'xv-key'} />
            <text x={50} y={62} textAnchor="middle" className="xv-big">
              {k}
            </text>
            {gone && (
              <text x={50} y={124} textAnchor="middle" className="xv-miss">
                evicted
              </text>
            )}
          </g>
        )
      })}
      <text x={400} y={370} textAnchor="middle" className="xv-small">
        Requests so far: {ASKS.slice(0, Math.min(step, ASKS.length)).join(' ') || 'none'}
      </text>
      <defs>
        <marker id="xv-head" viewBox="0 0 10 10" refX={8} refY={5} markerWidth={8} markerHeight={8} orient="auto">
          <path d="M0 0 L10 5 L0 10 z" className="xv-headfill" />
        </marker>
      </defs>
    </svg>
  )
}

export const LRU: Explainer = {
  kind: 'List',
  singleView: true,
  title: 'An LRU cache with room for 4',
  steps: [
    'The cache has room for 4 items. It keeps them in order of use: the most recent on the left, the one nobody has asked for in the longest time on the right.',
    'GET A: not in the cache, a miss. A is read from the database and put at the front.',
    'GET B: another miss. B goes to the front and A moves one place along.',
    'GET C: a miss. The cache now holds three items.',
    'GET D: a miss, and now the cache is full. A, asked for first, is at the far right: next in line to go.',
    'GET A again: a hit. A is served from the cache, and moves back to the front because it was just used. B is now the least recent.',
    'GET E: a miss, and there is no room. LRU evicts B, the item nobody asked for in the longest time, and puts E at the front.',
    'GET C: a hit. C jumps to the front. Being asked for is what keeps an item in the cache.',
    'GET F: a miss with a full cache. D is now the least recent, so D goes.',
    'That is LRU: items people keep asking for stay near the front and stay cached; items nobody asks for drift to the right and fall out.',
  ],
  View,
}
