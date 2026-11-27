import type { Scenario, SimContext } from '../types'
import { COLORS, RateMeter, every, num, p, pct, travelTime } from '../types'

/**
 * Design a news feed: Ana writes a post every two seconds, and readers like Ben open their feeds.
 *
 * Fan-out on read: nothing is prepared. Every feed open reads the latest posts of each of the 200 accounts
 * the reader follows from the post store: 200 database reads.
 * Fan-out on write: each post becomes a job in the queue, and the worker adds the post's id to the feed of
 * every follower, in the feed cache. A feed open is then one read from the cache.
 * Hybrid: an ordinary account's posts are fanned out as above. A celebrity's posts are not: they are read
 * from the post store when a feed is opened (one database read) and merged in. Jobs for a celebrity that
 * are already in the queue are thrown away.
 *
 * The post store does DB_READS reads a second, one after another. Work that arrives faster waits, and a
 * request that would wait longer than TIMEOUT fails. The worker writes WRITES feed entries a second, oldest
 * job first. The feed cache holds the feeds of READERS readers: when it fails it comes back empty, and a
 * feed is rebuilt from the post store (200 reads) the first time it is opened. Sizes are made up for the lesson.
 */
const FOLLOWS = 200
const FANOUT = { ordinary: 200, celebrity: 2_000_000 }
const READERS = 20
const DB_READS = 1600
const WRITES = 10_000
const TIMEOUT = 2
const POSTS_PER_S = 0.5
/** Milliseconds to read one ready-made feed from the cache, and feed writes that one blue packet stands for. */
const CACHE_MS = 10
const PER_PACKET = 1600
const FAST = 1.6

/** Things that happened lately, each with a size: [time, how many]. Read as a rate over the last 4 seconds. */
type Tally = [number, number][]
const perSecond = (log: Tally, now: number) => {
  while (log.length && now - log[0][0] > 4) log.shift()
  return log.reduce((sum, e) => sum + e[1], 0) / 4
}

interface S {
  opens: { t: number }
  posts: { t: number }
  /** The fan-out queue, oldest job first: feed writes still to do, whether a celebrity posted, when it was queued. */
  jobs: { left: number; big: boolean; at: number }[]
  /** Readers whose feed is in the cache. */
  built: Set<number>
  /** When the post store finishes the work it already has. */
  dbFreeAt: number
  /** Feed writes done since the last blue packet was drawn, and the milliseconds each recent feed open took. */
  unshown: number
  times: number[]
  served: RateMeter
  failed: RateMeter
  reads: Tally
  writes: Tally
}

/** Put some reads in the post store's line. Returns the seconds until they are done, or null if that is too long. */
function db(s: S, ctx: SimContext, reads: number) {
  const wait = Math.max(ctx.time, s.dbFreeAt) + reads / DB_READS - ctx.time
  if (ctx.failed.has('posts') || wait > TIMEOUT) return null
  s.dbFreeAt = ctx.time + wait
  return wait
}
const waiting = (s: S) => Math.round(s.jobs.reduce((sum, job) => sum + job.left, 0))

export const newsFeed: Scenario<S> = {
  init: () => ({
    opens: { t: 0 },
    posts: { t: 0 },
    jobs: [],
    built: new Set(Array.from({ length: READERS }, (_, i) => i)), // every reader's feed is ready at the start
    dbFreeAt: 0,
    unshown: 0,
    times: [],
    served: new RateMeter(),
    failed: new RateMeter(),
    reads: [],
    writes: [],
  }),

  tick(s, ctx, dt) {
    const design = p(ctx.params, 'design', 'push')
    const big = p(ctx.params, 'followers', 'ordinary') === 'celebrity'
    const cacheUp = !ctx.failed.has('feeds')
    if (!cacheUp) s.built.clear() // Redis keeps the feeds in memory: it comes back empty
    if (design === 'pull') s.jobs = []
    else if (design === 'hybrid') s.jobs = s.jobs.filter((job) => !job.big)

    // The worker writes feed entries for the oldest job, as fast as it can.
    if (design !== 'pull' && cacheUp && !ctx.failed.has('worker')) {
      let budget = WRITES * dt
      let finished = false
      while (budget > 0 && s.jobs.length) {
        const done = Math.min(budget, s.jobs[0].left)
        budget -= done
        s.unshown += done
        s.writes.push([ctx.time, done])
        s.jobs[0].left -= done
        if (s.jobs[0].left > 0) break
        s.jobs.shift()
        finished = true
      }
      if (finished || s.unshown >= PER_PACKET) {
        s.unshown = 0
        ctx.emit({ hops: ['queue', 'worker', 'feeds'], color: COLORS.sync, speed: FAST })
      }
    }

    every(s.opens, p(ctx.params, 'rps', 4) * ctx.traffic, dt, () => {
      const reader = Math.floor(ctx.rand() * READERS)
      // Fan-out on read, or a feed that is not in the cache: read all 200 followed accounts from the post store.
      if (design === 'pull' || !s.built.has(reader)) {
        const wait = db(s, ctx, FOLLOWS)
        if (wait === null) return ctx.emit({ hops: ['ben', 'app', 'posts'], color: COLORS.request, speed: FAST, dropAt: 2 })
        ctx.emit({ hops: ['ben', 'app', 'posts'], color: COLORS.request, back: true, backColor: COLORS.miss, speed: FAST, meta: { ms: wait * 1000, reads: FOLLOWS } })
        if (design === 'pull' || !cacheUp) return
        // The feed that was just built is put in the cache for next time.
        s.built.add(reader)
        return ctx.emit({ hops: ['app', 'feeds'], color: COLORS.sync, speed: FAST, delay: travelTime(ctx.scene, ['ben', 'app', 'posts', 'app'], FAST) })
      }
      // The feed is ready in the cache. In the hybrid, a celebrity's latest posts are read and merged in.
      const extra = design === 'hybrid' && big ? db(s, ctx, 1) : null
      if (extra !== null) ctx.emit({ hops: ['app', 'posts'], color: COLORS.miss, back: true, speed: FAST, delay: travelTime(ctx.scene, ['ben', 'app'], FAST), meta: { reads: 1 } })
      ctx.emit({ hops: ['ben', 'app', 'feeds'], color: COLORS.request, back: true, backColor: COLORS.hit, speed: FAST, meta: { ms: CACHE_MS + (extra ?? 0) * 1000 } })
    })

    every(s.posts, POSTS_PER_S * ctx.traffic, dt, () => {
      const stored = db(s, ctx, 1) !== null
      ctx.emit({ hops: ['ana', 'app', 'posts'], color: COLORS.write, speed: FAST, back: stored, dropAt: stored ? undefined : 2, meta: { post: true } })
    })
  },

  onArrive(s, trip, ctx, dropped) {
    const m = trip.meta ?? {}
    if (dropped) return s.failed.mark(ctx.time)
    if (m.reads) s.reads.push([ctx.time, m.reads as number])
    // A stored post is queued for fan-out, unless this design does not push it.
    const design = p(ctx.params, 'design', 'push')
    const big = p(ctx.params, 'followers', 'ordinary') === 'celebrity'
    if (design === 'pull' || (design === 'hybrid' && big)) return
    if (m.post) ctx.emit({ hops: ['app', 'queue'], color: COLORS.sync, speed: FAST, delay: travelTime(ctx.scene, ['posts', 'app'], FAST), meta: { job: true } })
    if (m.job) s.jobs.push({ left: big ? FANOUT.celebrity : FANOUT.ordinary, big, at: ctx.time })
  },

  onReturn(s, trip, ctx) {
    if (trip.meta?.ms === undefined) return
    s.served.mark(ctx.time)
    s.times.push(trip.meta.ms as number)
    if (s.times.length > 30) s.times.shift()
  },

  loads: (s) => ({ queue: Math.min(8, Math.ceil(waiting(s) / 2500)) }),

  stats(s, ctx) {
    const pull = p(ctx.params, 'design', 'push') === 'pull'
    const served = s.served.rate(ctx.time)
    const failed = s.failed.rate(ctx.time)
    // The post store cannot do more than DB_READS a second, however many are asked for.
    const reads = Math.min(DB_READS, perSecond(s.reads, ctx.time))
    const writes = perSecond(s.writes, ctx.time)
    const ms = s.times.length ? Math.round(s.times.reduce((a, b) => a + b, 0) / s.times.length) : 0
    const queued = waiting(s)
    const lost = ctx.failed.has('feeds')
    // How late a feed is: how long the oldest job has waited, or how long the worker needs for what is waiting.
    const behind = Math.max(s.jobs.length ? ctx.time - s.jobs[0].at : 0, queued / WRITES)
    return [
      { node: 'app', label: 'Feed opens / s', value: num(served), num: served, tone: served > 0 && !failed ? 'good' : 'neutral' },
      { node: 'app', label: 'Feed open time', value: served ? `${ms} ms` : '–', num: ms, tone: ms > 500 ? 'bad' : 'neutral' },
      { node: 'app', label: 'Database reads / s', value: num(reads, 0), num: reads, tone: reads > DB_READS * 0.9 ? 'bad' : 'neutral' },
      { node: 'app', label: 'Failed / s', value: num(failed), num: failed, tone: failed ? 'bad' : 'neutral' },
      { node: 'queue', label: 'Feed writes waiting', value: queued.toLocaleString('en-US'), num: queued, tone: queued > WRITES * 10 ? 'bad' : 'neutral' },
      { node: 'worker', label: 'Feed writes / s', value: num(writes, 0), num: writes },
      { node: 'worker', label: 'Feeds behind by', value: pull ? 'not used' : behind < 90 ? `${Math.round(behind)} s` : `${Math.round(behind / 60)} min`, num: pull ? undefined : behind, tone: behind > 10 ? 'bad' : 'neutral' },
      { node: 'feeds', label: 'Feeds in cache', value: lost ? 'lost' : pull ? 'not used' : `${s.built.size} of ${READERS}`, num: pull ? undefined : s.built.size, tone: lost ? 'bad' : 'neutral' },
      { node: 'posts', label: 'Busy', value: pct(reads / DB_READS), num: Math.round((reads / DB_READS) * 100), tone: reads > DB_READS * 0.9 ? 'bad' : 'neutral' },
    ]
  },
}
