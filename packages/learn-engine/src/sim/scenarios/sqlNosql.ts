import type { Params } from '../../types'
import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, every, num, p } from '../types'

/**
 * SQL and NoSQL: one shop, three stores, four kinds of request.
 *
 * Every request needs one or more database queries, and how many depends on whether the store fits the question.
 * A cart is one GET by key in Redis. A product page is one document in MongoDB, or three queries (product,
 * options, reviews) against PostgreSQL tables. An order is one transaction in PostgreSQL. A sales report is one
 * join in PostgreSQL; in MongoDB the app fetches the orders and then looks up the customer of each one itself.
 * A request fails when a store it needs is down. Times are a simple model, not measurements: 1 ms for a Redis
 * GET, 2 ms for a read by key, 5 ms for the order transaction, 6 ms for the report's join.
 */
type Kind = 'cart' | 'page' | 'order' | 'report'
type Store = 'pg' | 'mongo' | 'redis'
interface Query {
  store: Store
  ms: number
}
interface Req {
  kind: Kind
  from: string
  /** Queries that can only be sent once the first ones have answered. */
  then: Query[]
  /** Queries sent and not yet answered. */
  left: number
  queries: number
  ms: number
  failed: boolean
}
interface S {
  acc: { t: number }
  /** The latest requests that were answered. */
  done: Req[]
  failed: RateMeter
}

const NAME: Record<Store, string> = { pg: 'PostgreSQL', mongo: 'MongoDB', redis: 'Redis' }
/** Orders in one sales report: without a join, each one costs a lookup of its customer. */
const ORDERS_IN_REPORT = 5
const q = (store: Store, ms: number): Query => ({ store, ms })

/** The queries one request needs with the current settings: the first batch, and what must follow it. */
function plan(kind: Kind, params: Params): [first: Query[], then: Query[]] {
  if (kind === 'cart') return [[q('redis', 1)], []]
  if (kind === 'order') return [[q('pg', 5)], []]
  if (kind === 'page') return [p(params, 'catalogue', 'mongo') === 'pg' ? [q('pg', 2), q('pg', 2), q('pg', 2)] : [q('mongo', 2)], []]
  if (p(params, 'report', 'pg') === 'pg') return [[q('pg', 6)], []]
  return [[q('mongo', 3)], Array.from({ length: ORDERS_IN_REPORT }, () => q('mongo', 2))]
}

function send(req: Req, queries: Query[], ctx: SimContext, firstColor: string) {
  req.left = queries.length
  queries.forEach((query, i) =>
    ctx.emit({
      hops: ['app', query.store],
      color: i === 0 ? firstColor : COLORS.miss,
      back: true,
      backColor: COLORS.hit,
      dropAt: ctx.failed.has(query.store) ? 1 : undefined,
      delay: i * 0.15,
      speed: 1.5,
      meta: { req, query },
    }),
  )
}

function finish(s: S, req: Req, ctx: SimContext) {
  if (req.failed) s.failed.mark(ctx.time)
  else if (s.done.push(req) > 24) s.done.shift()
  ctx.emit({ hops: ['app', req.from], color: req.failed ? COLORS.error : COLORS.hit, reply: true })
}

export const sqlNosql: Scenario<S> = {
  init: () => ({ acc: { t: 0 }, done: [], failed: new RateMeter() }),

  tick(s, ctx, dt) {
    const reports = p(ctx.params, 'reportShare', 10) / 100
    every(s.acc, p(ctx.params, 'rps', 3) * ctx.traffic, dt, () => {
      const r = ctx.rand()
      const kind: Kind = ctx.rand() < reports ? 'report' : r < 0.5 ? 'page' : r < 0.8 ? 'cart' : 'order'
      const from = kind === 'report' ? 'owner' : ctx.rand() < 0.5 ? 'client' : 'client2'
      const req: Req = { kind, from, then: [], left: 0, queries: 0, ms: 0, failed: false }
      ctx.emit({ hops: [from, 'app'], color: kind === 'order' ? COLORS.write : COLORS.request, meta: { req, incoming: true } })
    })
  },

  onArrive(s, trip, ctx, dropped) {
    const req = trip.meta?.req as Req | undefined
    if (!req) return
    if (trip.meta!.incoming) {
      // The request reached the app: it now asks the store, or stores, that hold what it needs.
      const [first, then] = plan(req.kind, ctx.params)
      req.then = then
      return send(req, first, ctx, trip.color)
    }
    if (!dropped) return // the store has the query; onReturn hears the answer
    req.failed = true
    if (--req.left === 0) finish(s, req, ctx)
  },

  onReturn(s, trip, ctx) {
    const req = trip.meta!.req as Req
    req.queries++
    req.ms += (trip.meta!.query as Query).ms
    if (--req.left > 0) return
    if (req.failed || !req.then.length) return finish(s, req, ctx)
    // No join: only now that the orders are back can the app look up each one's customer.
    const then = req.then
    req.then = []
    send(req, then, ctx, COLORS.miss)
  },

  stats(s, ctx) {
    const average = (of: (r: Req) => number) => (s.done.length ? s.done.reduce((sum, r) => sum + of(r), 0) / s.done.length : 0)
    const queries = average((r) => r.queries)
    const time = average((r) => r.ms)
    // Failures come at under one a second at the default traffic, so they are counted over the last 5 s, not 3.
    const failed = s.failed.rate(ctx.time, 5)
    /** What one request of this kind costs right now, from the same plan the packets follow. */
    const cost = (label: string, kind: Kind): Stat => {
      const all = plan(kind, ctx.params).flat()
      const down = all.find((query) => ctx.failed.has(query.store))
      if (down) return { node: 'app', label, value: `fails: ${NAME[down.store]} is down`, tone: 'bad' }
      const ms = all.reduce((sum, query) => sum + query.ms, 0)
      return { node: 'app', label, value: `${all.length} ${all.length === 1 ? 'query' : 'queries'} · ${ms} ms`, tone: all.length > 1 ? 'bad' : 'good' }
    }
    return [
      { node: 'app', label: 'Queries per request', value: s.done.length ? num(queries) : '–', num: queries, tone: queries > 1.5 ? 'bad' : 'good' },
      { node: 'app', label: 'Database time per request', value: s.done.length ? `${num(time)} ms` : '–', num: time, tone: 'neutral' },
      cost('Product page', 'page'),
      cost('Sales report', 'report'),
      { node: 'app', label: 'Failed / s', value: num(failed), num: failed, tone: failed ? 'bad' : 'neutral' },
    ]
  },
}
