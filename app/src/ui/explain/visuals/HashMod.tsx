import type { Explainer } from '../types'
import { useIsPhone } from '@runeazy/learn-engine/stage/useIsPhone'

/** Twelve user ids and the number their hash gives (made small so the sums can be checked by eye). */
export const KEYS = [
  { id: 'u1', h: 17 },
  { id: 'u2', h: 22 },
  { id: 'u3', h: 9 },
  { id: 'u4', h: 30 },
  { id: 'u5', h: 13 },
  { id: 'u6', h: 26 },
  { id: 'u7', h: 4 },
  { id: 'u8', h: 35 },
  { id: 'u9', h: 19 },
  { id: 'u10', h: 8 },
  { id: 'u11', h: 27 },
  { id: 'u12', h: 12 },
]

/** Keys whose shard changes when N goes from 3 to 4. */
export const moved = (keys = KEYS) => keys.filter((k) => k.h % 3 !== k.h % 4)

const COL = 170
const TOP = 120

function View({ step }: { step: number }) {
  const phone = useIsPhone()
  // 0: the keys and their hashes · 1: N = 3 · 2: N = 4 · 3: what moved · 4: the sum
  const n = step <= 1 ? 3 : 4
  const placed = step >= 1
  const showMoved = step >= 3
  const gone = new Set(moved().map((k) => k.id))
  const rule = placed ? `shard = hash(key) % ${n}` : 'Each key has a hash'
  const x0 = n === 3 ? 140 : 55
  const perShard: number[] = Array(n).fill(0)
  if (phone) return (
    <div className="mobile-detail is-single-diagram" role="group" aria-label="Keys placed on shards by hash mod N">
      <p><strong>{rule}</strong></p>
      <ul className="shard-key-grid" aria-label="Key assignments">
        {KEYS.map(({ id, h }) => {
          const changed = showMoved && gone.has(id)
          return <li key={id} data-tone={changed ? 'bad' : undefined}>
            <strong>{id}</strong>
            <span key={placed ? n : 'hash'} className={placed ? 'diagram-reveal' : undefined}>
              {placed ? `${h} % ${n} = ${h % n}` : `Hash ${h}`}
            </span>
            {showMoved && <small>{changed ? `From shard ${h % 3}` : 'Same shard'}</small>}
          </li>
        })}
      </ul>
      {showMoved && <p><strong>{gone.size} of {KEYS.length}</strong> keys changed shard.</p>}
    </div>
  )
  return (
    <svg viewBox="0 0 800 400" className="xv" role="img" aria-label="Keys placed on shards by hash mod N">
      <text x={400} y={40} textAnchor="middle" className="xv-label xv-strong">
        {placed ? `shard = hash(key) % ${n}` : 'Each key has a hash: a number from the key'}
      </text>
      {placed &&
        Array.from({ length: n }, (_, s) => (
          <g key={s} className="xv-move" style={{ transform: `translate(${x0 + s * COL}px, ${TOP - 50}px)` }}>
            <rect width={150} height={300} rx={8} className={step === 2 && s === 3 ? 'xv-shard is-new' : 'xv-shard'} />
            <text x={75} y={30} textAnchor="middle" className="xv-label xv-strong">
              Shard {s}
            </text>
          </g>
        ))}
      {KEYS.map((k, i) => {
        let x: number
        let y: number
        if (!placed) {
          x = 60 + (i % 6) * 120
          y = 130 + Math.floor(i / 6) * 90
        } else {
          const s = k.h % n
          const row = perShard[s]++
          x = x0 + s * COL + 10 + (row % 2) * 68
          y = TOP + Math.floor(row / 2) * 52
        }
        const hot = showMoved && gone.has(k.id)
        return (
          <g key={k.id} className="xv-move" style={{ transform: `translate(${x}px, ${y}px)` }}>
            <rect width={62} height={42} rx={6} className={hot ? 'xv-key is-miss' : 'xv-key'} />
            <text x={31} y={18} textAnchor="middle" className="xv-small">
              {k.id}
            </text>
            <text x={31} y={34} textAnchor="middle" className="xv-mono">
              {placed ? `${k.h}%${n}=${k.h % n}` : `h=${k.h}`}
            </text>
          </g>
        )
      })}
      {showMoved && (
        <text x={400} y={392} textAnchor="middle" className="xv-miss">
          {moved().length} of {KEYS.length} keys changed shard: their data has to be copied across the network
        </text>
      )}
    </svg>
  )
}

export const HASH_MOD: Explainer = {
  kind: 'Grid',
  singleView: true,
  title: 'hash % N, from 3 shards to 4',
  steps: [
    'Twelve users, each with a hash: a number worked out from the user id. The same id always gives the same number.',
    'With 3 shards, each key goes to shard hash % 3, the remainder after dividing by 3. u1 has hash 17: 17 % 3 is 2, so u1 lives on shard 2. The keys spread out evenly.',
    'Traffic grows and a fourth shard is added. The rule becomes hash % 4, and almost every remainder changes. Watch the keys jump.',
    `Highlighted: the keys that landed on a different shard. ${moved().length} of 12 moved, not just the few the new shard needs.`,
    'Nine of these twelve keys changed shards. With evenly distributed hashes, growing from N to N + 1 moves about N / (N + 1) keys. The next idea shows why a consistent hash ring moves fewer.',
  ],
  View,
}
