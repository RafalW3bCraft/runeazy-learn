import type { Params } from '../../types'
import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, every, num, p, travelTime } from '../types'

/**
 * Indexes and slow queries: an app server with a pool of 10 connections to one PostgreSQL database.
 *
 * Six in ten requests are the My orders page: a read that finds the orders of one customer. Without an
 * index on customer_id the database reads every row (a sequential scan), so the read takes longer the more
 * rows the table has. With the index it reads a few pages, whatever the size. Three in ten requests are
 * product pages from other visitors, one quick lookup by key each, and one in ten is a new order.
 *
 * Every query holds one connection for as long as it runs. A request that finds all 10 in use waits in
 * line at the app server, behind whoever came first, and fails if it has waited TIMEOUT seconds. A write
 * stores the row and then updates every index on the table: the primary key, the index on customer_id if
 * it exists, and each extra index. All times and sizes are a simple model, not measurements.
 */
const POOL = 10
const TIMEOUT = 2
/** Rows a sequential scan gets through in one millisecond. */
const ROWS_PER_MS = 5000
/** Milliseconds for a lookup through an index, for storing one row, and for updating one index. */
const LOOKUP_MS = 1
const ROW_MS = 1
const PER_INDEX_MS = 1
/** Megabytes one index takes for every million rows. */
const MB_PER_MILLION = 21.4
/** An answer that took this long is drawn orange. */
const SLOW_MS = 100
/** Packets move a little faster than normal, so a busy stage stays readable. */
const FAST = 1.6

interface Req {
  kind: 'orders' | 'product' | 'write'
  from: string
  /** When it reached the app server. */
  arrived: number
}

interface S {
  acc: { t: number }
  /** Queries the database has: when each gives its connection back, and when its answer leaves. */
  jobs: { free: number; answerAt: number; req: Req; slow: boolean }[]
  /** Requests waiting at the app server for a free connection, oldest first. */
  waiting: Req[]
  answered: RateMeter
  failed: RateMeter
  /** Milliseconds recent pages spent waiting for a connection plus running their query. */
  times: { orders: number[]; product: number[] }
}

/** What the controls say about the table: its size, its indexes, and how long a read and a write take. */
function table(params: Params) {
  const rows = Number(p(params, 'rows', '10000'))
  const index = p(params, 'index', false)
  const count = 1 + (index ? 1 : 0) + p(params, 'extra', 0)
  return { rows, index, count, readMs: index ? LOOKUP_MS : rows / ROWS_PER_MS, writeMs: ROW_MS + count * PER_INDEX_MS }
}

const colorOf = (req: Req) => (req.kind === 'write' ? COLORS.write : COLORS.request)
const fail = (ctx: SimContext, from: string) => ctx.emit({ hops: ['app', from], color: COLORS.error, speed: FAST, reply: true, meta: { kind: 'no' } })
const average = (list: number[]) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : 0)

const inUse = (s: S, ctx: SimContext) => s.jobs.filter((job) => job.free > ctx.time).length

/** A free connection takes a request: its query goes to the database and holds the connection until it is done. */
function start(s: S, ctx: SimContext, req: Req) {
  const { readMs, writeMs } = table(ctx.params)
  const ms = req.kind === 'orders' ? readMs : req.kind === 'product' ? LOOKUP_MS : writeMs
  const took = (ctx.time - req.arrived) * 1000 + ms
  if (req.kind !== 'write') {
    s.times[req.kind].push(took)
    if (s.times[req.kind].length > 12) s.times[req.kind].shift()
  }
  const free = ctx.time + ms / 1000
  s.jobs.push({ free, answerAt: free + travelTime(ctx.scene, ['app', 'db'], FAST), req, slow: took >= SLOW_MS })
  ctx.emit({ hops: ['app', 'db'], color: colorOf(req), speed: FAST })
}

export const indexes: Scenario<S> = {
  init: () => ({ acc: { t: 0 }, jobs: [], waiting: [], answered: new RateMeter(), failed: new RateMeter(), times: { orders: [], product: [] } }),

  tick(s, ctx, dt) {
    const appDown = ctx.failed.has('app')
    if (appDown || ctx.failed.has('db')) {
      // The connections are gone. If the app server is still up, everyone it was holding gets an error.
      if (!appDown) for (const req of [...s.jobs.map((job) => job.req), ...s.waiting]) fail(ctx, req.from)
      s.jobs = []
      s.waiting = []
    }
    // Queries that are done send their answer back.
    for (const job of s.jobs.filter((j) => j.answerAt <= ctx.time)) {
      ctx.emit({ hops: ['db', 'app', job.req.from], color: job.slow ? COLORS.miss : COLORS.hit, speed: FAST, reply: true, meta: { kind: 'ok' } })
    }
    s.jobs = s.jobs.filter((j) => j.answerAt > ctx.time)
    // Whoever has waited too long for a connection gets an error. Free connections go to the oldest in line.
    while (s.waiting.length && ctx.time - s.waiting[0].arrived > TIMEOUT) fail(ctx, s.waiting.shift()!.from)
    while (s.waiting.length && inUse(s, ctx) < POOL) start(s, ctx, s.waiting.shift()!)

    every(s.acc, p(ctx.params, 'rps', 12) * ctx.traffic, dt, () => {
      const dice = ctx.rand()
      const req: Req = { kind: dice < 0.6 ? 'orders' : dice < 0.9 ? 'product' : 'write', from: dice < 0.6 || dice >= 0.9 ? 'client' : 'browse', arrived: 0 }
      ctx.emit({ hops: [req.from, 'app'], color: colorOf(req), speed: FAST, dropAt: appDown ? 1 : undefined, meta: { kind: 'in', req } })
    })
  },

  onArrive(s, trip, ctx, dropped) {
    const meta = trip.meta
    if (meta?.kind === 'ok') return s.answered.mark(ctx.time)
    // The query found the database down: the app server answers with an error.
    if (meta?.kind === 'lost') return fail(ctx, meta.from as string)
    if (meta?.kind === 'no' || dropped) return s.failed.mark(ctx.time)
    if (meta?.kind !== 'in') return
    const req: Req = { ...(meta.req as Req), arrived: ctx.time }
    if (ctx.failed.has('db')) ctx.emit({ hops: ['app', 'db'], color: colorOf(req), speed: FAST, dropAt: 1, meta: { kind: 'lost', from: req.from } })
    else if (!s.waiting.length && inUse(s, ctx) < POOL) start(s, ctx, req)
    else s.waiting.push(req)
  },

  loads: (s) => ({ app: Math.min(1, s.waiting.length / (2 * POOL)) }),

  stats(s, ctx) {
    const { rows, index, count, readMs, writeMs } = table(ctx.params)
    const down = ctx.failed.has('db')
    const busy = inUse(s, ctx)
    const answered = s.answered.rate(ctx.time)
    const failed = s.failed.rate(ctx.time)
    const mb = (count * rows * MB_PER_MILLION) / 1e6
    const size = mb >= 1000 ? `${num(mb / 1000)} GB` : `${num(mb, mb < 10 ? 1 : 0)} MB`
    const page = (node: string, label: string, list: number[]): Stat => {
      const ms = average(list)
      return { node, label, value: list.length ? `${ms} ms` : '–', num: ms, tone: ms >= 1000 ? 'bad' : 'neutral' }
    }
    return [
      page('client', 'My orders page time', s.times.orders),
      page('browse', 'Product page time', s.times.product),
      { node: 'app', label: 'Answered / s', value: num(answered), num: answered, tone: answered > 0 && !failed ? 'good' : 'neutral' },
      { node: 'app', label: 'Failed / s', value: num(failed), num: failed, tone: failed ? 'bad' : 'neutral' },
      { node: 'app', label: 'Waiting for a connection', value: String(s.waiting.length), num: s.waiting.length, tone: s.waiting.length >= POOL ? 'bad' : 'neutral' },
      { node: 'db', label: 'Read plan', value: index ? 'Index Scan: a few pages' : 'Seq Scan: every row', num: index ? 1 : 0 },
      { node: 'db', label: 'Read time', value: `${readMs} ms`, num: readMs, tone: readMs >= 1000 ? 'bad' : 'neutral' },
      { node: 'db', label: 'Write time', value: `${writeMs} ms`, num: writeMs, tone: writeMs >= 8 ? 'bad' : 'neutral' },
      { node: 'db', label: 'Connections busy', value: down ? 'database is off' : `${busy} of ${POOL}`, num: busy, tone: down || busy >= POOL ? 'bad' : 'neutral' },
      { node: 'db', label: 'Indexes on disk', value: `${count} ${count === 1 ? 'index' : 'indexes'}, ${size}`, num: mb },
    ]
  },
}
