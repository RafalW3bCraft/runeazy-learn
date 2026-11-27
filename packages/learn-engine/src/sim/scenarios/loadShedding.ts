import type { Scenario, SimContext } from '../types'
import { COLORS, RateMeter, every, num, p, travelTime } from '../types'

/**
 * Load shedding and graceful degradation: a shop server with more requests than it can answer.
 *
 * Customers send three kinds of request through NGINX to one Gunicorn server: checkouts, product pages and
 * the "you may also like" box, which the server fills by calling the recommendation service. The server has
 * WORKERS workers, each doing one request at a time, and every request waits its turn in one line (the
 * listen backlog), first come first served. NGINX waits TIMEOUT seconds for an answer and then gives the
 * customer a 504. The server is never told: it still does the work later, for nobody.
 *
 * With "Shed load early", a worker first reads how long the request has waited in line. Over the limit, it
 * answers 503 with Retry-After at once and does no work. One limit holds for every kind, or with "Shed by
 * priority" each kind has its own: recommendations go first, checkouts last. "Turn off recommendations" fills
 * the box from a bestseller list in memory, without calling the recommendation service. With that service
 * down, the call fails at once and the server uses the same list.
 */
type Kind = 'checkout' | 'page' | 'recs'
/** Share of the traffic, seconds of work, and the queue-time limit when shedding by priority. */
const KINDS: Record<Kind, { share: number; cost: number; limit: number; color: string }> = {
  checkout: { share: 0.15, cost: 0.4, limit: 0.8, color: COLORS.write },
  page: { share: 0.55, cost: 0.2, limit: 0.4, color: COLORS.request },
  recs: { share: 0.3, cost: 0.5, limit: 0.25, color: COLORS.dns },
}
const WORKERS = 4
/** One queue-time limit for every kind, when not shedding by priority. */
const LIMIT = 0.5
/** NGINX's proxy_read_timeout, Gunicorn's listen backlog, and the work to fill the box from memory. */
const [TIMEOUT, BACKLOG, FALLBACK] = [2, 2048, 0.02]
const [FAST, CALL] = [3.5, 8]

/** A request at the server. `arrived`: when it joined the line. `deadline`: when NGINX gives up on it. */
interface Req { kind: Kind; arrived: number; deadline: number; late: boolean; finish: number }
const METERS = ['good', 'late', 'shed', 'timeouts', 'lost', 'calls', 'orders'] as const
type Meter = (typeof METERS)[number]
interface S {
  acc: { t: number }
  line: Req[]
  working: Req[]
  /** Time and queue time of each request that left the line lately. */
  waits: [number, number][]
  m: Record<Meter, RateMeter>
}

/** An answer of its own, back to the customer: from the server, or (a 504) from NGINX. */
const reply = (ctx: SimContext, from: 'app' | 'gateway', ok: boolean) =>
  ctx.emit({ hops: from === 'app' ? ['app', 'gateway', 'client'] : ['gateway', 'client'], color: ok ? COLORS.hit : COLORS.error, speed: FAST, reply: true })

function start(s: S, r: Req, ctx: SimContext) {
  let cost = KINDS[r.kind].cost * (0.6 + 0.8 * ctx.rand())
  if (r.kind === 'recs') {
    const down = ctx.failed.has('recs')
    if (p(ctx.params, 'degrade', false)) cost = FALLBACK
    else {
      s.m.calls.mark(ctx.time)
      ctx.emit({ hops: ['app', 'recs'], color: COLORS.sync, speed: CALL, back: true, dropAt: down ? 1 : undefined })
      if (down) cost = FALLBACK + 0.03 // connection refused at once: the bestseller list instead
    }
  } else if (r.kind === 'checkout') ctx.emit({ hops: ['app', 'db'], color: COLORS.write, speed: CALL, back: true })
  r.finish = ctx.time + cost
  s.working.push(r)
}

export const loadShedding: Scenario<S> = {
  init: () => ({ acc: { t: 0 }, line: [], working: [], waits: [], m: Object.fromEntries(METERS.map((k) => [k, new RateMeter()])) as Record<Meter, RateMeter> }),

  tick(s, ctx, dt) {
    every(s.acc, p(ctx.params, 'rps', 10) * ctx.traffic, dt, () => {
      const x = ctx.rand()
      const kind: Kind = x < KINDS.checkout.share ? 'checkout' : x < KINDS.checkout.share + KINDS.page.share ? 'page' : 'recs'
      ctx.emit({ hops: ['client', 'gateway', 'app'], color: KINDS[kind].color, speed: FAST, dropAt: s.line.length >= BACKLOG ? 2 : undefined, meta: { kind } })
    })

    // Finished work: an answer in time, or one that NGINX stopped waiting for.
    for (const r of s.working.filter((r) => r.finish <= ctx.time)) {
      if (r.kind === 'checkout') s.m.orders.mark(ctx.time)
      if (r.late) {
        s.m.late.mark(ctx.time)
        ctx.emit({ hops: ['app', 'gateway'], color: COLORS.error, speed: FAST, reply: true, dropAt: 1 })
      } else {
        s.m.good.mark(ctx.time)
        reply(ctx, 'app', true)
      }
    }
    s.working = s.working.filter((r) => r.finish > ctx.time)

    // NGINX gives up after TIMEOUT seconds and answers 504. The request stays in the server's line or work.
    for (const r of [...s.line, ...s.working]) {
      if (r.late || r.deadline > ctx.time) continue
      r.late = true
      s.m.timeouts.mark(ctx.time)
      if (r.kind === 'checkout') s.m.lost.mark(ctx.time)
      reply(ctx, 'gateway', false)
    }

    // A free worker takes the next request in line. Shedding first looks at how long it waited.
    const shed = p(ctx.params, 'shed', true)
    const byPriority = p(ctx.params, 'priority', true)
    while (s.line.length && s.working.length < WORKERS) {
      const r = s.line.shift()!
      const waited = ctx.time - r.arrived
      s.waits.push([ctx.time, waited])
      if (shed && waited > (byPriority ? KINDS[r.kind].limit : LIMIT)) {
        s.m.shed.mark(ctx.time)
        if (r.kind === 'checkout') s.m.lost.mark(ctx.time)
        reply(ctx, 'app', false) // 503 with Retry-After, in about a millisecond
      } else start(s, r, ctx)
    }
    s.waits = s.waits.filter(([t]) => ctx.time - t <= 3)
  },

  onArrive(s, trip, ctx, dropped) {
    const kind = trip.meta?.kind as Kind | undefined
    if (!kind || dropped) return
    const hop = travelTime(ctx.scene, ['gateway', 'app'], FAST)
    s.line.push({ kind, arrived: ctx.time, deadline: ctx.time + TIMEOUT - hop, late: false, finish: 0 })
  },

  loads: (s) => ({ app: Math.min(1, s.line.length / 40) }),

  stats(s, ctx) {
    const rate = (k: Meter) => s.m[k].rate(ctx.time)
    const perSecond = (node: string, label: string, n: number, tone?: 'good' | 'bad') => ({ node, label, value: num(n), num: n, tone: n > 0 ? tone : undefined })
    const queue = s.waits.length ? s.waits.reduce((a, [, w]) => a + w, 0) / s.waits.length : 0
    const degrade = p(ctx.params, 'degrade', false)
    const late = rate('late')
    return [
      perSecond('client', 'Sent / s', ctx.flow('client')),
      perSecond('client', 'Checkouts failed / s', rate('lost'), 'bad'),
      perSecond('gateway', 'Requests / s', ctx.flow('gateway')),
      perSecond('gateway', 'Timed out (504) / s', rate('timeouts'), 'bad'),
      perSecond('app', 'Goodput / s', rate('good'), late ? undefined : 'good'),
      perSecond('app', 'Answered too late / s', late, 'bad'),
      perSecond('app', 'Shed (503) / s', rate('shed')),
      { node: 'app', label: 'Queue time', value: `${num(queue, 2)} s`, num: queue, tone: queue > 1 ? 'bad' : undefined },
      { node: 'app', label: 'Waiting in line', value: String(s.line.length), num: s.line.length, tone: s.line.length > 20 ? 'bad' : undefined },
      perSecond('recs', 'Calls / s', rate('calls'), ctx.failed.has('recs') ? 'bad' : undefined),
      { node: 'recs', label: 'Recommendations', value: degrade ? 'off: bestsellers' : 'on' },
      perSecond('db', 'Orders saved / s', rate('orders')),
    ]
  },
}
