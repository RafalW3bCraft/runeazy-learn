import type { Scenario } from '../types'
import { COLORS, RateMeter, every, num, p, pct, travelTime } from '../types'

/** Cache-aside: check the cache first; on a miss read the database and fill the cache (LRU). */
const KEYS = 60

interface S {
  acc: { t: number }
  lru: Map<number, true>
  recent: boolean[]
  dbReads: RateMeter
  dbErrors: number
}

/** Popular items are requested far more often (a Zipf-like curve), like real traffic. */
function pickKey(rand: () => number) {
  const weights = Array.from({ length: KEYS }, (_, k) => 1 / (k + 1))
  let r = rand() * weights.reduce((a, b) => a + b, 0)
  for (let k = 0; k < KEYS; k++) {
    r -= weights[k]
    if (r <= 0) return k
  }
  return KEYS - 1
}

export const caching: Scenario<S> = {
  init: () => ({ acc: { t: 0 }, lru: new Map(), recent: [], dbReads: new RateMeter(), dbErrors: 0 }),

  tick(s, ctx, dt) {
    const cacheOn = p(ctx.params, 'cacheOn', true) && !ctx.failed.has('cache')
    const size = p(ctx.params, 'cacheSize', 15)
    if (!cacheOn) s.lru.clear() // memory is wiped: it comes back cold, like a restarted Redis
    while (s.lru.size > size) s.lru.delete(s.lru.keys().next().value!)

    every(s.acc, p(ctx.params, 'rps', 4), dt, () => {
      const key = pickKey(() => ctx.rand())
      const hit = cacheOn && s.lru.has(key)
      s.recent.push(hit)
      if (s.recent.length > 60) s.recent.shift()

      if (hit) {
        s.lru.delete(key)
        s.lru.set(key, true) // most recently used
        ctx.emit({ hops: ['client', 'app', 'cache'], color: COLORS.request, back: true, backColor: COLORS.hit })
        return
      }
      const dbDown = ctx.failed.has('db')
      ctx.emit({
        hops: ['client', 'app', 'db'],
        color: COLORS.request,
        back: true,
        backColor: COLORS.miss,
        dropAt: dbDown ? 2 : undefined,
        meta: { kind: 'miss' },
      })
      if (!dbDown && cacheOn && size > 0) {
        s.lru.set(key, true)
        while (s.lru.size > size) s.lru.delete(s.lru.keys().next().value!)
        // After the database answers, the app writes the value into the cache.
        ctx.emit({
          hops: ['app', 'cache'],
          color: COLORS.sync,
          delay: travelTime(ctx.scene, ['client', 'app', 'db', 'app']),
        })
      }
    })
  },

  onArrive(s, trip, ctx, dropped) {
    if (trip.meta?.kind !== 'miss') return
    if (dropped) s.dbErrors++
    else s.dbReads.mark(ctx.time)
  },

  stats: (s, ctx) => {
    const hits = s.recent.filter(Boolean).length
    const rate = s.recent.length ? hits / s.recent.length : 0
    return [
      { node: 'cache', label: 'Cache hit rate', value: s.recent.length ? pct(rate) : '–', tone: rate > 0.6 ? 'good' : rate < 0.3 ? 'bad' : 'neutral' },
      { node: 'db', label: 'Database reads / s', value: num(s.dbReads.rate(ctx.time)) },
      { node: 'cache', label: 'Items in cache', value: `${s.lru.size} / ${p(ctx.params, 'cacheSize', 15)}` },
      ...(s.dbErrors ? [{ node: 'db', label: 'Failed reads', value: String(s.dbErrors), tone: 'bad' as const }] : []),
    ]
  },
}
