import type { Scenario, SimContext, Trip } from '../types'
import { COLORS, RateMeter, every, num, p, pct, travelTime } from '../types'

/**
 * Design a URL shortener: many clicks on short links (reads) and a few new links (writes).
 *
 * Every request goes through the load balancer to one of two app servers, which take turns. For a click, the
 * app looks the short code up in the cache (Redis). On a hit it answers at once. On a miss it reads the
 * database (PostgreSQL), answers, and puts the link in the cache for the next click. A new link is one write
 * to the database.
 *
 * Clicks are lopsided: a chosen share goes to the 10 most popular links and the rest is spread over 300
 * others. The cache holds 40 links and drops the least recently used. The database does one thing at a time
 * and each read or write takes DB_MS, so it manages about 8 a second. Work that arrives faster waits in
 * line, and a request that would wait longer than TIMEOUT fails. New links are not added to the clicked set.
 */
const APPS = ['app1', 'app2']
const HOT = 10
const COLD = 300
const CACHE_SIZE = 40
/** Milliseconds to answer from the cache, and to do one read or write in the database. */
const HIT_MS = 5
const DB_MS = 120
/** Seconds an app server waits for the database before it gives up. */
const TIMEOUT = 2
/** One new link for every 20 clicks. */
const CLICKS_PER_NEW_LINK = 20
/** Packets move a little faster than normal, so a busy stage stays readable. */
const FAST = 1.4

interface S {
  clicks: { t: number }
  writes: { t: number }
  /** Whose turn it is at the load balancer. */
  turn: number
  /** Links in the cache, least recently used first. */
  lru: Map<number, true>
  /** Was each recent click a cache hit? */
  recent: boolean[]
  /** Milliseconds each recent redirect took. */
  times: number[]
  /** When the database finishes the work it already has. */
  dbFreeAt: number
  served: RateMeter
  dbReads: RateMeter
  failed: RateMeter
}

/** Put one read or write in the database's line. Returns the seconds until it is done, or null if that is too long. */
function dbWork(s: S, ctx: SimContext) {
  const wait = Math.max(ctx.time, s.dbFreeAt) + DB_MS / 1000 - ctx.time
  if (ctx.failed.has('db') || wait > TIMEOUT) return null
  s.dbFreeAt = ctx.time + wait
  return wait
}

export const urlShortener: Scenario<S> = {
  init: () => ({
    clicks: { t: 0 },
    writes: { t: 0 },
    turn: 0,
    lru: new Map(),
    recent: [],
    times: [],
    dbFreeAt: 0,
    served: new RateMeter(),
    dbReads: new RateMeter(),
    failed: new RateMeter(),
  }),

  tick(s, ctx, dt) {
    const cacheOn = p(ctx.params, 'cacheOn', true) && !ctx.failed.has('cache')
    if (!cacheOn) s.lru.clear() // Redis keeps links in memory: switched off, it comes back empty
    const rps = p(ctx.params, 'rps', 5) * ctx.traffic

    /** Send one request to the next app server that is up. With none up, it fails at the load balancer. */
    const send = (trip: (app: string) => Trip) => {
      const up = APPS.filter((id) => !ctx.failed.has(id))
      if (!up.length) return ctx.emit({ hops: ['client', 'lb'], color: COLORS.request, dropAt: 1, speed: FAST })
      ctx.emit({ speed: FAST, ...trip(up[s.turn++ % up.length]) })
    }

    every(s.clicks, rps, dt, () =>
      send((app) => {
        const popular = ctx.rand() < p(ctx.params, 'hot', 80) / 100
        const link = popular ? Math.floor(ctx.rand() * HOT) : HOT + Math.floor(ctx.rand() * COLD)
        const hit = cacheOn && s.lru.has(link)
        s.recent.push(hit)
        if (s.recent.length > 50) s.recent.shift()
        if (hit) {
          s.lru.delete(link)
          s.lru.set(link, true) // most recently used
          s.times.push(HIT_MS)
          return { hops: ['client', 'lb', app, 'cache'], color: COLORS.request, back: true, backColor: COLORS.hit, meta: { kind: 'redirect' } }
        }
        const wait = dbWork(s, ctx)
        if (wait === null) return { hops: ['client', 'lb', app, 'db'], color: COLORS.request, dropAt: 3 }
        s.times.push(wait * 1000)
        if (cacheOn) {
          s.lru.set(link, true)
          if (s.lru.size > CACHE_SIZE) s.lru.delete(s.lru.keys().next().value!)
          // Once the database has answered, the app puts the link in the cache.
          ctx.emit({ hops: [app, 'cache'], color: COLORS.sync, speed: FAST, delay: travelTime(ctx.scene, ['client', 'lb', app, 'db', app], FAST) })
        }
        return { hops: ['client', 'lb', app, 'db'], color: COLORS.request, back: true, backColor: COLORS.miss, meta: { kind: 'redirect', read: true } }
      }),
    )

    every(s.writes, rps / CLICKS_PER_NEW_LINK, dt, () =>
      send((app) => ({ hops: ['client', 'lb', app, 'db'], color: COLORS.write, back: true, dropAt: dbWork(s, ctx) === null ? 3 : undefined })),
    )
    while (s.times.length > 40) s.times.shift()
  },

  onArrive(s, trip, ctx, dropped) {
    if (dropped) s.failed.mark(ctx.time)
    else if (trip.meta?.read) s.dbReads.mark(ctx.time)
  },

  onReturn(s, trip, ctx) {
    if (trip.meta?.kind === 'redirect') s.served.mark(ctx.time)
  },

  stats(s, ctx) {
    const served = s.served.rate(ctx.time)
    const reads = s.dbReads.rate(ctx.time)
    const failed = s.failed.rate(ctx.time)
    const hitRate = s.recent.length ? s.recent.filter(Boolean).length / s.recent.length : 0
    const ms = s.times.length ? Math.round(s.times.reduce((a, b) => a + b, 0) / s.times.length) : 0
    return [
      { node: 'lb', label: 'Redirects / s', value: num(served), num: served, tone: served > 0 && !failed ? 'good' : 'neutral' },
      { node: 'cache', label: 'Cache hit rate', value: s.recent.length ? pct(hitRate) : '–', num: Math.round(hitRate * 100), tone: hitRate > 0.6 ? 'good' : hitRate < 0.3 ? 'bad' : 'neutral' },
      { node: 'db', label: 'Database reads / s', value: num(reads), num: reads, tone: reads > 7 ? 'bad' : 'neutral' },
      { node: 'lb', label: 'Answer time', value: served ? `${ms} ms` : '–', num: ms, tone: ms > 500 ? 'bad' : 'neutral' },
      { node: 'lb', label: 'Failed / s', value: num(failed), num: failed, tone: failed ? 'bad' : 'neutral' },
      { node: 'cache', label: 'Links in cache', value: `${s.lru.size} of ${CACHE_SIZE}` },
    ]
  },
}
