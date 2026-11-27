import type { Params } from '../../types'
import type { Scenario } from '../types'
import { COLORS, RateMeter, every, num, p, pct } from '../types'

/** Sharding: split users across databases by key. Compare modulo hashing with consistent hashing. */
const SHARDS = ['s1', 's2', 's3', 's4']
const SHARD_COLORS = [COLORS.request, COLORS.hit, COLORS.sync, COLORS.write]
const USERS = 400
const VNODES = 60
/**
 * Seconds of requests each shard's Requests / s counts. A shard gets only about 2 requests a second, and over
 * the usual 3 s that count jumps between 1 and 4, which hides the even split the number is there to show.
 */
const RATE_WINDOW = 10

/** FNV-1a plus a murmur3 finaliser, so near-identical strings land far apart on the ring. */
function hash(str: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}

function buildRing(n: number) {
  const ring: [number, number][] = []
  for (let s = 0; s < n; s++) for (let v = 0; v < VNODES; v++) ring.push([hash(`shard-${s}#${v}`), s])
  return ring.sort((a, b) => a[0] - b[0])
}
const RINGS = { 3: buildRing(3), 4: buildRing(4) } as const

function shardFor(user: number, n: 3 | 4, method: string) {
  const h = hash(`user:${user}`)
  if (method === 'modulo') return h % n
  const ring = RINGS[n]
  for (const [point, shard] of ring) if (point >= h) return shard
  return ring[0][1]
}

function movedFraction(method: string) {
  let moved = 0
  for (let u = 0; u < USERS; u++) if (shardFor(u, 3, method) !== shardFor(u, 4, method)) moved++
  return moved / USERS
}
const MOVED = { modulo: movedFraction('modulo'), consistent: movedFraction('consistent') }

interface S {
  acc: { t: number }
  perShard: RateMeter[]
  failed: number
}

const shardCount = (params: Params) => (p(params, 'addShard', false) ? 4 : 3)

export const sharding: Scenario<S> = {
  init: () => ({ acc: { t: 0 }, perShard: SHARDS.map(() => new RateMeter()), failed: 0 }),

  tick(s, ctx, dt) {
    const method = p(ctx.params, 'method', 'modulo')
    const n = shardCount(ctx.params) as 3 | 4
    every(s.acc, p(ctx.params, 'rps', 6), dt, () => {
      const user = Math.floor(ctx.rand() * USERS)
      const shard = shardFor(user, n, method)
      const id = SHARDS[shard]
      const down = ctx.failed.has(id)
      if (down) s.failed++
      else s.perShard[shard].mark(ctx.time)
      ctx.emit({
        hops: ['client', 'app', id],
        color: SHARD_COLORS[shard],
        back: !down,
        dropAt: down ? 2 : undefined,
      })
    })
  },

  stats: (s, ctx) => {
    const method = p(ctx.params, 'method', 'modulo') as 'modulo' | 'consistent'
    const added = p(ctx.params, 'addShard', false)
    const n = shardCount(ctx.params)
    const moved = MOVED[method]
    return [
      {
        node: 'app',
        label: added ? 'Users that had to move' : 'Users who would move',
        value: pct(moved),
        tone: moved > 0.5 ? 'bad' : 'good',
      },
      // Each shard shows its own requests per second on the stage.
      ...SHARDS.slice(0, n).map((id, i) => {
        const rate = s.perShard[i].rate(ctx.time, RATE_WINDOW)
        return { node: id, label: 'Requests / s', value: num(rate), num: rate }
      }),
      ...(s.failed ? [{ node: 'client', label: 'Users who lost access', value: String(s.failed), tone: 'bad' as const }] : []),
    ]
  },
}
